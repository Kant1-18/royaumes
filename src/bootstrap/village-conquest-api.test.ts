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
import { type Conquest, TERRITORY_TOPICS, type TerritoryMap } from '@/modules/territory/contracts'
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
  // Nina a aussi un bourg, bâti et gardé, à quelques cases de son village.
  const store = createEventStore(api.db)
  const stream = `village-${NINA}`
  const borough = tileIdOf({ x: home.x, y: home.y + 4 })
  await store.append(stream, (await store.read(stream)).length, [
    {
      type: 'ColonyFounded',
      data: { colonyId: 'b1', name: 'Hautbourg', tileId: borough, cost: {}, at: T0 },
    },
    {
      type: 'SiteUnified',
      data: { unificationId: 'u1', site: borough, kind: 'colony', rank: 1, at: T0 },
    },
    {
      type: 'ColonyUpgraded',
      data: { colonyId: 'b1', building: 'wall', toLevel: 1, cost: {}, at: T0 },
    },
  ] as unknown as NewEvent[])
  await settle(api)
  return { api, nina, lands, borough }
}

describe('Conquête du village principal', () => {
  it('prend la capitale et ses terres, qui devient un bourg ; le vaincu perd son armée', async () => {
    const { api, nina, lands, borough } = await setup()
    // Une terre lointaine, hors du territoire de la capitale : elle reste à Nina.
    const home0 = nina.home as { x: number; y: number }
    const far = tileIdOf({ x: home0.x + 9, y: home0.y })
    // Une case plus proche de son bourg que de sa capitale : elle reste à Nina.
    const byBorough = tileIdOf({ x: home0.x, y: home0.y + 3 })
    await seize(api, NINA, 'Brumeval', [far, byBorough])
    // Une case revendiquée et unifiée au nom de la capitale, sans troupe : elle passe.
    const claimed = tileIdOf({ x: home0.x, y: home0.y - 2 })
    const store = createEventStore(api.db)
    await store.append(`tile-${claimed}`, 0, [
      {
        type: 'TileUnified',
        data: {
          playerId: NINA,
          unificationId: 'fondation',
          claimedAs: 'Brumeval',
          site: tileIdOf(home0),
          dissolved: {},
          seq: 1,
          at: T0,
        },
      } as unknown as NewEvent,
    ])
    await settle(api)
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
    expect(fallen).toMatchObject({ unplaced: true, ousted: true, home: null })
    expect(fallen.tiles.map((t) => t.tileId).sort()).toEqual([byBorough, far].sort())
    expect(fallen.army.soldier).toBe(0)
    // Bâtiments et ressources restent au vaincu : rien n'est pillé.
    expect(fallen.levels).toEqual(nina.levels)
    expect(fallen.stock.wood).toBeGreaterThanOrEqual(ninaStock.wood)
    expect(fallen.reports[0]).toMatchObject({ role: 'defense', outcome: 'defeat', conquest: true })

    // Seule la capitale tombe : Nina garde son bourg, et son titre.
    expect(fallen.colonies).toMatchObject([{ tileId: borough, name: 'Hautbourg', borough: true }])
    expect(fallen.rank).toBe(1)
    const alice = await villageOf(api)
    expect(alice.colonies).toMatchObject([{ tileId: site, name: 'Brumeval', borough: true }])
    expect(alice.rank).toBe(1)
    expect(alice.colonies[0]?.garrison.knight).toBeGreaterThan(0)
    expect(alice.campaigns).toEqual([])
    const territory = (await (await api.get('/api/territory')).json()) as TerritoryMap
    for (const tileId of [...lands, claimed]) {
      expect(
        territory.tiles.find((t) => t.tileId === tileId),
        tileId,
      ).toMatchObject({
        ownerId: 'alice',
        unified: true,
      })
    }
    expect(territory.tiles.find((t) => t.tileId === byBorough)?.ownerId).toBe(NINA)

    // Réparation par l'administration : une terre de la capitale restée chez Nina (comme
    // après une conquête faite avant la règle) passe à Alice, et une seconde fois rien.
    const left = lands[0] as string
    const stream = `tile-${left}`
    const version = (await store.read(stream)).length
    await store.append(stream, version, [
      {
        type: 'TileTransferred',
        data: { transferId: 'retour', from: 'alice', to: NINA, toName: 'Brumeval', seq: 9, at: T0 },
      } as unknown as NewEvent,
    ])
    const repaired = await api.post(`/api/admin/games/archive/repair-conquest/${site}`, {}, 'admin')
    expect(repaired.status).toBe(200)
    expect(((await repaired.json()) as { moved: number }).moved).toBeGreaterThanOrEqual(1)
    await settle(api)
    const after = (await (await api.get('/api/territory')).json()) as TerritoryMap
    expect(after.tiles.find((t) => t.tileId === left)?.ownerId).toBe('alice')
    expect(after.tiles.find((t) => t.tileId === far)?.ownerId).toBe(NINA)
    const again = await api.post(`/api/admin/games/archive/repair-conquest/${site}`, {}, 'admin')
    expect(((await again.json()) as { moved: number }).moved).toBe(0)
    const map = (await (await api.get('/api/map')).json()) as WorldMap
    expect(map.villages.map((v) => v.playerId)).toEqual(['alice'])
    expect(map.colonies.map((c) => [c.tileId, c.playerId]).sort()).toEqual(
      [
        [site, 'alice'],
        [borough, NINA],
      ].sort(),
    )
    expect(territory.tiles.find((t) => t.tileId === far)?.ownerId).toBe(NINA)

    // Le vaincu relève son village ailleurs, et on ne peut plus l'attaquer avant cela.
    expect(
      (await api.post('/api/realm/village/raids', { targetId: NINA, units: { knight: 1 } })).status,
    ).toBe(404)
    expect((await api.post('/api/realm/village/join', {}, NINA)).status).toBe(200)
    const back = await villageOf(api, NINA)
    expect(back).toMatchObject({ unplaced: false, ousted: false })
    expect(back.home).not.toEqual(nina.home)
  })

  it('rend ses terres au vaincu qui reprend sa capitale', async () => {
    const { api, nina, lands } = await setup()
    await endow(api, 'alice', { knight: 60 })
    await api.post('/api/realm/village/raids', {
      targetId: NINA,
      units: { knight: 60 },
      conquest: true,
    })
    api.advance(30)
    await settle(api)
    const site = tileIdOf(nina.home as { x: number; y: number })
    expect((await api.post('/api/realm/village/join', {}, NINA)).status).toBe(200)
    // Alice tient aussi, par ses troupes, une case près de l'ancienne capitale.
    const near = tileIdOf({ x: (nina.home?.x ?? 0) + 2, y: nina.home?.y ?? 0 })
    await seize(api, 'alice', 'Valombre', [near])
    await settle(api)

    // Nina reprend son ancienne capitale, devenue bourg d'Alice : le Village annonce la
    // conquête au Territoire, comme après une bataille gagnée.
    const conquest: Conquest = {
      conquestId: 'reprise',
      site,
      from: 'alice',
      to: NINA,
      toName: 'Brumeval',
    }
    await createEventStore(api.db).append(
      'test-reprise',
      0,
      [{ type: 'Noted', data: {} } as unknown as NewEvent],
      [{ topic: TERRITORY_TOPICS.conquest, payload: conquest }],
    )
    await settle(api)
    const territory = (await (await api.get('/api/territory')).json()) as TerritoryMap
    for (const tileId of [...lands, near]) {
      expect(territory.tiles.find((t) => t.tileId === tileId)?.ownerId, tileId).toBe(NINA)
    }
    // Le Village de chacun l'apprend : les terres comptent pour Nina, plus pour Alice.
    const ninaTiles = (await villageOf(api, NINA)).tiles.map((t) => t.tileId)
    const aliceTiles = (await villageOf(api)).tiles.map((t) => t.tileId)
    for (const tileId of [...lands, near]) {
      expect(ninaTiles).toContain(tileId)
      expect(aliceTiles).not.toContain(tileId)
    }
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
