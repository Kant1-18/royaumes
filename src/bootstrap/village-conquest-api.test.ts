import { describe, expect, it } from 'vitest'
import type { WorldMap } from '@/modules/map/contracts'
import {
  hexOf,
  REALM_TOPICS,
  type TileUpdateRequest,
  tileIdOf,
  type VillageView,
  yieldOf,
} from '@/modules/realm/contracts'
import type { TerritoryMap } from '@/modules/territory/contracts'
import { createEventStore, type NewEvent } from '@/platform/event-store/event-store'
import { createTestApi } from './testing'

type TestApi = Awaited<ReturnType<typeof createTestApi>>

// Joueur rival dont le village s'élève près de celui d'Alice (voir territory-api.test.ts).
const NINA = 'rival60'
const T0 = Date.UTC(2026, 0, 1)

async function villageOf(api: TestApi, player = 'alice'): Promise<VillageView> {
  return ((await (await api.get('/api/realm/village', player)).json()) as { view: VillageView })
    .view
}

/** Le village du joueur reçoit des unités, comme s'il les avait achetées. */
async function endow(api: TestApi, playerId: string, units: Record<string, number>) {
  const store = createEventStore(api.db)
  const stream = `village-${playerId}`
  const version = (await store.read(stream)).length
  const events = Object.entries(units).map(([unit, count]) => ({
    type: 'UnitsBought',
    data: { unit, count, cost: {}, at: T0 },
  }))
  await store.append(stream, version, events as unknown as NewEvent[])
}

/** Le joueur tient déjà ces cases, comme après une expédition victorieuse. */
async function seize(api: TestApi, playerId: string, name: string, tileIds: string[]) {
  const store = createEventStore(api.db)
  for (const tileId of tileIds) {
    const event = {
      type: 'TileOccupied',
      data: {
        expeditionId: `seed-${tileId}`,
        playerId,
        playerName: name,
        units: { soldier: 1 },
        claimed: true,
        seq: 1,
        at: T0,
      },
    }
    const update: TileUpdateRequest = {
      playerId,
      tileId,
      seq: 1,
      held: true,
      yield: yieldOf(hexOf(tileId) as { x: number; y: number }),
      world: 0,
    }
    await store.append(
      `tile-${tileId}`,
      0,
      [event as unknown as NewEvent],
      [{ topic: REALM_TOPICS.tileUpdate, payload: update }],
    )
  }
}

/** Distribue la boîte d'envoi jusqu'au bout, comme le battement du serveur. */
async function settle(api: TestApi) {
  for (let i = 0; i < 5; i++) await api.get('/api/territory')
}

/** Deux villages voisins : Nina tient deux cases et garde une petite armée. */
async function setup() {
  const api = await createTestApi()
  await api.post('/api/realm/village', { name: 'Valombre' })
  await api.post('/api/realm/village', { name: 'Brumeval' }, NINA)
  const nina = await villageOf(api, NINA)
  const home = nina.home as { x: number; y: number }
  const lands = [tileIdOf({ x: home.x + 1, y: home.y }), tileIdOf({ x: home.x - 1, y: home.y })]
  await seize(api, NINA, 'Brumeval', lands)
  await endow(api, NINA, { soldier: 20 })
  await settle(api)
  return { api, nina, lands }
}

describe('Conquête du village principal', () => {
  it('prend les terres et le village, qui devient un bourg ; le vaincu perd son armée', async () => {
    const { api, nina, lands } = await setup()
    // 20 soldats et des défenses décuplées : 240 + 10 × 40 = 640, contre 60 × 28 = 1 680.
    await endow(api, 'alice', { knight: 60 })
    const ninaStock = (await villageOf(api, NINA)).stock
    const sent = await api.post('/api/realm/village/raids', {
      targetId: NINA,
      units: { knight: 60 },
      conquest: true,
    })
    expect(sent.status).toBe(201)

    api.advance(30)
    await settle(api)
    const site = tileIdOf(nina.home as { x: number; y: number })
    const fallen = await villageOf(api, NINA)
    expect(fallen).toMatchObject({ unplaced: true, ousted: true, home: null, tiles: [] })
    expect(fallen.army.soldier).toBe(0)
    // Bâtiments et ressources restent au vaincu : rien n'est pillé.
    expect(fallen.levels).toEqual(nina.levels)
    expect(fallen.stock.wood).toBeGreaterThanOrEqual(ninaStock.wood)
    expect(fallen.reports[0]).toMatchObject({ role: 'defense', outcome: 'defeat', conquest: true })

    const alice = await villageOf(api)
    expect(alice.colonies).toMatchObject([{ tileId: site, name: 'Brumeval', borough: true }])
    expect(alice.colonies[0]?.garrison.knight).toBeGreaterThan(0)
    expect(alice.campaigns).toEqual([])
    const territory = (await (await api.get('/api/territory')).json()) as TerritoryMap
    for (const tileId of lands) {
      expect(territory.tiles.find((t) => t.tileId === tileId)).toMatchObject({
        ownerId: 'alice',
        unified: true,
      })
    }
    const map = (await (await api.get('/api/map')).json()) as WorldMap
    expect(map.villages.map((v) => v.playerId)).toEqual(['alice'])
    expect(map.colonies).toMatchObject([{ tileId: site, playerId: 'alice', borough: true }])

    // Le vaincu relève son village ailleurs, et on ne peut plus l'attaquer avant cela.
    expect(
      (await api.post('/api/realm/village/raids', { targetId: NINA, units: { knight: 1 } })).status,
    ).toBe(404)
    expect((await api.post('/api/realm/village/join', {}, NINA)).status).toBe(200)
    const back = await villageOf(api, NINA)
    expect(back).toMatchObject({ unplaced: false, ousted: false })
    expect(back.home).not.toEqual(nina.home)
  })

  it('échoue contre des défenses décuplées, sans rien piller', async () => {
    const { api } = await setup()
    // Assez pour piller (20 × 28 = 560 contre 20 × 12 + 40), pas pour conquérir (640).
    await endow(api, 'alice', { knight: 20 })
    await api.post('/api/realm/village/raids', {
      targetId: NINA,
      units: { knight: 20 },
      conquest: true,
    })
    api.advance(30)
    await settle(api)
    const nina = await villageOf(api, NINA)
    expect(nina).toMatchObject({ unplaced: false, ousted: false })
    expect(nina.reports.find((r) => !r.tileId)).toMatchObject({
      outcome: 'victory',
      conquest: true,
    })
    const alice = await villageOf(api)
    expect(alice.colonies).toEqual([])
    expect(alice.army.knight).toBe(0)
  })
})
