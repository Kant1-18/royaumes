import { describe, expect, it } from 'vitest'
import type { WorldMap } from '@/modules/map/contracts'
import {
  canEnter,
  EXPEDITION_RANGE,
  type Hex,
  hexDistance,
  hexOf,
  isClaimable,
  neighbours,
  shortestPath,
  tileIdOf,
  type VillageView,
} from '@/modules/realm/contracts'
import type { TerritoryMap } from '@/modules/territory/contracts'
import { createEventStore, type NewEvent } from '@/platform/event-store/event-store'
import { createTestApi } from './testing'

type TestApi = Awaited<ReturnType<typeof createTestApi>>

// Les villages sont placés à l'écart les uns des autres. Le joueur rival a un identifiant
// choisi pour que son village s'élève assez près de celui d'Alice : la forêt TILE est à portée
// des deux villages.
const NINA = 'rival60'
const TILE = '32-20'

async function villageOf(api: TestApi, player = 'alice'): Promise<VillageView> {
  return ((await (await api.get('/api/realm/village', player)).json()) as { view: VillageView })
    .view
}

async function mapOf(api: TestApi): Promise<TerritoryMap> {
  return (await (await api.get('/api/territory')).json()) as TerritoryMap
}

/** Fonde un village, bâtit la caserne et entraîne des soldats. */
async function arm(api: TestApi, player: string, name: string, soldiers: number) {
  await api.post('/api/realm/village', { name }, player)
  api.advance(10)
  expect((await api.post('/api/realm/village/upgrade', { building: 'farm' }, player)).status).toBe(
    200,
  )
  api.advance(10)
  for (const building of ['barracks', 'smelter']) {
    expect((await api.post('/api/realm/village/upgrade', { building }, player)).status).toBe(200)
  }
  api.advance(30)
  const train = await api.post(
    '/api/realm/village/train',
    { unit: 'soldier', count: soldiers },
    player,
  )
  expect(train.status).toBe(200)
}

describe('API du territoire', () => {
  it('occupe une case, puis la perd au profit d’une armée plus forte', async () => {
    const api = await createTestApi()
    await arm(api, 'alice', 'Valombre', 3)
    await arm(api, NINA, 'Brumeval', 8)
    api.advance(5)

    const woodBefore = (await villageOf(api)).ratesPerMinute.wood
    const sent = await api.post('/api/realm/village/expeditions', {
      tileId: TILE,
      units: { soldier: 3 },
    })
    expect(sent.status).toBe(201)
    expect(((await sent.json()) as { view: VillageView }).view.expeditions).toMatchObject([
      { tileId: TILE },
    ])

    api.advance(10)
    expect((await mapOf(api)).tiles).toMatchObject([
      { tileId: TILE, ownerId: 'alice', ownerName: 'Valombre', garrison: 3 },
    ])
    const alice = await villageOf(api)
    expect(alice.expeditions).toEqual([])
    expect(alice.ratesPerMinute.wood).toBe(woodBefore + 9)
    expect(alice.tiles).toMatchObject([{ tileId: TILE }])

    // Nina attaque avec une armée plus nombreuse.
    expect(
      (
        await api.post(
          '/api/realm/village/expeditions',
          { tileId: TILE, units: { soldier: 8 } },
          NINA,
        )
      ).status,
    ).toBe(201)
    api.advance(10)
    expect((await mapOf(api)).tiles).toMatchObject([{ tileId: TILE, ownerId: NINA }])

    const after = await villageOf(api)
    expect(after.ratesPerMinute.wood).toBe(woodBefore)
    expect(after.tiles).toEqual([])
    expect(after.reports[0]).toMatchObject({ tileId: TILE, role: 'defense', outcome: 'defeat' })
    const nina = await villageOf(api, NINA)
    expect(nina.reports[0]).toMatchObject({ tileId: TILE, role: 'attack', outcome: 'victory' })
  })

  it('rappelle une garnison, dont les unités sont aussitôt disponibles au village', async () => {
    const api = await createTestApi()
    await arm(api, 'alice', 'Valombre', 4)
    api.advance(5)
    await api.post('/api/realm/village/expeditions', { tileId: TILE, units: { soldier: 4 } })
    api.advance(10)
    expect((await villageOf(api)).army.soldier).toBe(0)

    expect((await api.post(`/api/territory/tiles/${TILE}/recall`, {}, NINA)).status).toBe(403)
    expect((await api.post(`/api/territory/tiles/${TILE}/recall`, {})).status).toBe(200)
    expect((await mapOf(api)).tiles).toEqual([])

    // Sans attendre : la garnison a rejoint l'armée, prête à repartir.
    const alice = await villageOf(api)
    expect(alice.army.soldier).toBe(4)
    expect(alice.tiles).toEqual([])
  })

  it('fonde une colonie sur une case tenue, que plus aucune expédition ne peut prendre', async () => {
    const api = await createTestApi()
    await arm(api, 'alice', 'Valombre', 3)
    await arm(api, NINA, 'Brumeval', 8)
    expect((await api.post('/api/realm/village/upgrade', { building: 'mine' })).status).toBe(200)

    // Une colonie ne se fonde que sur une case tenue.
    const early = await api.post('/api/realm/village/colonies', { tileId: TILE, name: 'Bourg' })
    expect(early.status).toBe(422)
    expect((await early.json()).error.code).toBe('TILE_NOT_HELD')

    await api.post('/api/realm/village/expeditions', { tileId: TILE, units: { soldier: 3 } })
    // Le temps d'accumuler les ressources de la fondation.
    api.advance(600)
    const res = await api.post('/api/realm/village/colonies', { tileId: TILE, name: 'Bourg' })
    expect(res.status).toBe(201)
    const view = ((await res.json()) as { view: VillageView }).view
    expect(view.colonies).toMatchObject([{ name: 'Bourg', tileId: TILE }])

    const map = (await (await api.get('/api/map')).json()) as WorldMap
    expect(map.colonies).toMatchObject([{ tileId: TILE, playerId: 'alice', name: 'Bourg' }])

    // L'armée de Nina, plus nombreuse, est arrêtée par la colonie.
    await api.post('/api/realm/village/expeditions', { tileId: TILE, units: { soldier: 8 } }, NINA)
    api.advance(10)
    expect((await mapOf(api)).tiles).toMatchObject([{ tileId: TILE, ownerId: 'alice' }])
    const nina = await villageOf(api, NINA)
    expect(nina.reports[0]).toMatchObject({ tileId: TILE, outcome: 'defeat' })
  })

  it("s'arrête pour combattre sur une case adverse rencontrée en chemin", async () => {
    const api = await createTestApi()
    await arm(api, 'alice', 'Valombre', 3)
    await arm(api, NINA, 'Brumeval', 8)
    api.advance(5)
    await api.post('/api/realm/village/expeditions', { tileId: TILE, units: { soldier: 3 } })
    api.advance(10)
    expect((await mapOf(api)).tiles).toMatchObject([{ tileId: TILE, ownerId: 'alice' }])

    // Nina vise une case au-delà de celle d'Alice, par un chemin qui la traverse.
    const nina = await villageOf(api, NINA)
    const home = nina.home as Hex
    const tile = hexOf(TILE) as Hex
    const toTile = shortestPath(home, tile, (h) => canEnter(h, 0)) as Hex[]
    const beyond = neighbours(tile).find(
      (h) =>
        hexDistance(home, h) <= EXPEDITION_RANGE &&
        hexDistance(home, h) > hexDistance(home, tile) &&
        isClaimable(h) &&
        canEnter(h, 0),
    ) as Hex
    expect(beyond).toBeDefined()
    const path = [...toTile, beyond].map(tileIdOf)
    const sent = await api.post(
      '/api/realm/village/expeditions',
      { tileId: tileIdOf(beyond), units: { soldier: 8 }, path },
      NINA,
    )
    expect(sent.status).toBe(201)
    api.advance(10)

    // Le combat a eu lieu sur la case d'Alice : Nina la prend, et n'atteint pas la suivante.
    expect((await mapOf(api)).tiles).toMatchObject([{ tileId: TILE, ownerId: NINA }])
    expect((await villageOf(api, NINA)).reports[0]).toMatchObject({
      tileId: TILE,
      outcome: 'victory',
    })
  })

  it('livre combat sur une case tenue rencontrée en chemin, puis poursuit le raid', async () => {
    const api = await createTestApi()
    await arm(api, 'alice', 'Valombre', 3)
    await arm(api, NINA, 'Brumeval', 8)
    api.advance(5)
    await api.post('/api/realm/village/expeditions', { tileId: TILE, units: { soldier: 3 } })
    api.advance(10)

    // Nina attaque le village d'Alice par un chemin qui traverse la case tenue par Alice.
    const alice = await villageOf(api)
    const nina = await villageOf(api, NINA)
    const tile = hexOf(TILE) as Hex
    const toTile = shortestPath(nina.home as Hex, tile, (h) => canEnter(h, 0)) as Hex[]
    const toVillage = shortestPath(tile, alice.home as Hex, (h) => canEnter(h, 0)) as Hex[]
    const path = [...toTile, ...toVillage].map(tileIdOf)
    expect(new Set(path).size).toBe(path.length)
    const raid = await api.post(
      '/api/realm/village/raids',
      { targetId: 'alice', units: { soldier: 8 }, path },
      NINA,
    )
    expect(raid.status).toBe(201)
    expect(((await raid.json()) as { view: VillageView }).view.campaigns).toMatchObject([
      { targetId: 'alice', path },
    ])
    api.advance(30)

    // Le combat a eu lieu sur la case : la garnison d'Alice est défaite et la case libérée,
    // puis les survivants de Nina poursuivent leur marche jusqu'au village d'Alice.
    expect((await mapOf(api)).tiles).toEqual([])
    expect((await villageOf(api)).tiles).toEqual([])
    const after = await villageOf(api, NINA)
    const onTile = after.reports.find((r) => r.tileId === TILE)
    expect(onTile).toMatchObject({ role: 'attack', outcome: 'victory' })
    expect(onTile?.losses.soldier).toBeLessThan(8)
    const atVillage = after.reports.find((r) => r.role === 'attack' && !r.tileId)
    expect(atVillage).toMatchObject({ opponentId: 'alice' })
    expect(atVillage?.losses.soldier).toBeLessThanOrEqual(8 - (onTile?.losses.soldier ?? 0))
    expect(after.campaigns).toEqual([])
    const defender = await villageOf(api)
    expect(defender.reports.some((r) => r.role === 'defense' && !r.tileId)).toBe(true)
  })

  it('refuse une case hors de portée (422)', async () => {
    const api = await createTestApi()
    await arm(api, 'alice', 'Valombre', 2)
    const res = await api.post('/api/realm/village/expeditions', {
      tileId: '0-0',
      units: { soldier: 1 },
    })
    expect(res.status).toBe(422)
  })
})

describe('Armées en route', () => {
  it('montre aux autres joueurs les armées en marche, et les retire à leur arrivée', async () => {
    const api = await createTestApi()
    await arm(api, 'alice', 'Valombre', 3)
    await arm(api, NINA, 'Brumeval', 1)
    const store = createEventStore(api.db)
    const march = {
      expeditionId: 'm1',
      playerId: 'alice',
      playerName: 'Valombre',
      tileId: '30-20',
      units: { soldier: 3 },
      path: ['31-20', '30-20'],
      stepMs: 60_000,
      startedAt: Date.UTC(2026, 0, 1),
      world: 0,
      raid: { defenderId: NINA },
    }
    await store.append('march-m1', 0, [
      { type: 'MarchStarted', data: { ...march, at: march.startedAt } } as unknown as NewEvent,
    ])
    const seen = (await (await api.get('/api/territory', NINA)).json()) as TerritoryMap
    expect(seen.marches).toMatchObject([
      { playerId: 'alice', playerName: 'Valombre', units: 3, raid: true, status: 'marching' },
    ])
    // Sans mode de vie Intrigue, Nina n'en voit que l'effectif ; Alice, sa composition.
    expect(seen.marches[0]?.detail).toBeNull()
    const own = (await (await api.get('/api/territory')).json()) as TerritoryMap
    expect(own.marches[0]?.detail).toEqual({ soldier: 3 })
    await store.append('march-m1', 1, [
      { type: 'MarchEnded', data: { index: 1, at: march.startedAt } } as unknown as NewEvent,
    ])
    expect(
      ((await (await api.get('/api/territory', NINA)).json()) as TerritoryMap).marches,
    ).toEqual([])
  })
})
