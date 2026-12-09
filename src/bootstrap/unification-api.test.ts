import { describe, expect, it } from 'vitest'
import type { WorldMap } from '@/modules/map/contracts'
import {
  hexOf,
  REALM_TOPICS,
  type TileUpdateRequest,
  type VillageView,
  yieldOf,
} from '@/modules/realm/contracts'
import type { TerritoryMap, UnificationStatus } from '@/modules/territory/contracts'
import { createEventStore, type NewEvent } from '@/platform/event-store/event-store'
import { createTestApi } from './testing'

type TestApi = Awaited<ReturnType<typeof createTestApi>>

// Joueur rival dont le village s'élève près de celui d'Alice (voir territory-api.test.ts).
const NINA = 'rival60'

async function villageOf(api: TestApi, player = 'alice'): Promise<VillageView> {
  return ((await (await api.get('/api/realm/village', player)).json()) as { view: VillageView })
    .view
}

async function unificationOf(api: TestApi, site: string, player = 'alice') {
  const res = await api.get(`/api/territory/unification/${site}`, player)
  return ((await res.json()) as { unification: UnificationStatus }).unification
}

/**
 * Le joueur tient déjà ces cases : leurs flux reçoivent une occupation, et son village
 * l'annonce de chacune, comme après une expédition victorieuse.
 */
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
        at: Date.UTC(2026, 0, 1),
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

/** Fonde un village, bâtit la caserne et entraîne des soldats. */
async function arm(api: TestApi, player: string, name: string, soldiers: number) {
  await api.post('/api/realm/village', { name }, player)
  api.advance(10)
  await api.post('/api/realm/village/upgrade', { building: 'farm' }, player)
  api.advance(10)
  for (const building of ['barracks', 'smelter']) {
    await api.post('/api/realm/village/upgrade', { building }, player)
  }
  api.advance(30)
  await api.post('/api/realm/village/train', { unit: 'soldier', count: soldiers }, player)
  api.advance(10)
}

describe('API de l’unification', () => {
  it('unifie le village puis une colonie, qui devient un bourg attaquable', async () => {
    const api = await createTestApi()
    await arm(api, 'alice', 'Valombre', 3)
    await arm(api, NINA, 'Brumeval', 12)
    const alice = await villageOf(api)
    const home = `${alice.home?.x}-${alice.home?.y}`

    // Le territoire du village : toutes ses cases occupables, puis l'unification.
    const before = await unificationOf(api, home)
    expect(before).toMatchObject({ kind: 'village', range: 6, unified: false, rank: 0 })
    expect(before.missing.length).toBe(before.required)
    const early = await api.post(`/api/territory/unification/${home}`, {})
    expect(early.status).toBe(409)
    await seize(api, 'alice', 'Valombre', before.missing)
    await settle(api)
    const res = await api.post(`/api/territory/unification/${home}`, {})
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ rank: 1 })
    await settle(api)

    expect((await villageOf(api)).rank).toBe(1)
    const map = (await (await api.get('/api/map')).json()) as WorldMap
    expect(map.villages.find((v) => v.playerId === 'alice')?.rank).toBe(1)
    const tiles = ((await (await api.get('/api/territory')).json()) as TerritoryMap).tiles
    const sample = tiles.find((t) => t.tileId === before.missing[0])
    expect(sample).toMatchObject({ ownerId: 'alice', unified: true, garrison: 0 })

    // Une colonie sur une terre unifiée, puis l'unification de son territoire : vicomte.
    api.advance(600)
    const site = before.missing[0] as string
    const founded = await api.post('/api/realm/village/colonies', { tileId: site, name: 'Bourg' })
    expect(founded.status).toBe(201)
    const colony = await unificationOf(api, site)
    expect(colony).toMatchObject({ kind: 'colony', range: 4, villageFirst: false })
    await seize(api, 'alice', 'Valombre', colony.missing)
    await settle(api)
    expect(await (await api.post(`/api/territory/unification/${site}`, {})).json()).toEqual({
      rank: 2,
    })
    await settle(api)
    const view = await villageOf(api)
    expect(view.rank).toBe(2)
    expect(view.colonies).toMatchObject([{ tileId: site, borough: true, wall: { level: 0 } }])
    const after = (await (await api.get('/api/map')).json()) as WorldMap
    expect(after.colonies).toMatchObject([{ tileId: site, borough: true }])

    // Nina pille le bourg : la bataille est livrée chez Alice, au nom du bourg.
    const raid = await api.post(
      '/api/realm/village/raids',
      { targetId: 'alice', units: { soldier: 12 }, site },
      NINA,
    )
    expect(raid.status).toBe(201)
    expect(((await raid.json()) as { view: VillageView }).view.campaigns).toMatchObject([
      { targetId: 'alice', targetName: 'Bourg (Valombre)' },
    ])
    api.advance(600)
    const defender = await villageOf(api)
    expect(defender.reports.some((r) => r.role === 'defense' && r.opponentId === NINA)).toBe(true)
    // Le bourg reste au joueur, avec son titre.
    expect(defender.rank).toBe(2)
    expect(defender.colonies[0]?.borough).toBe(true)
  })

  it("refuse d'attaquer une simple colonie comme un bourg", async () => {
    const api = await createTestApi()
    await arm(api, 'alice', 'Valombre', 3)
    await arm(api, NINA, 'Brumeval', 4)
    const raid = await api.post(
      '/api/realm/village/raids',
      { targetId: 'alice', units: { soldier: 4 }, site: '1-1' },
      NINA,
    )
    expect(raid.status).toBe(404)
  })
})
