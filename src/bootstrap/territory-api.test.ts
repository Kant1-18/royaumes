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
  yieldOf,
} from '@/modules/realm/contracts'
import type { TerritoryMap } from '@/modules/territory/contracts'
import { createTestApi, grantUnits } from './testing'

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
    expect(alice.ratesPerMinute.wood).toBe(woodBefore + 6)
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
    // Le temps d'accumuler les ressources de la fondation. Il faut aussi un colon.
    api.advance(600)
    const lonely = await api.post('/api/realm/village/colonies', { tileId: TILE, name: 'Bourg' })
    expect((await lonely.json()).error.code).toBe('SETTLER_REQUIRED')
    await grantUnits(api, 'alice', { settler: 1 })
    const res = await api.post('/api/realm/village/colonies', { tileId: TILE, name: 'Bourg' })
    expect(res.status).toBe(201)
    const view = ((await res.json()) as { view: VillageView }).view
    expect(view.colonies).toMatchObject([{ name: 'Bourg', tileId: TILE }])
    expect(view.army.settler).toBe(0)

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

describe('Nouvelle carte', () => {
  it('est réservée aux administrateurs (403)', async () => {
    const api = await createTestApi()
    const res = await api.post('/api/realm/world/reset', {})
    expect(res.status).toBe(403)
    expect(((await (await api.get('/api/realm/world')).json()) as { world: number }).world).toBe(0)
  })

  it('efface terres et garnisons, régénère le terrain et replace les villages', async () => {
    const api = await createTestApi()
    await arm(api, 'alice', 'Valombre', 3)
    await arm(api, NINA, 'Brumeval', 8)
    api.advance(5)

    // Alice tient une case, gardée par ses trois soldats.
    await api.post('/api/realm/village/expeditions', { tileId: TILE, units: { soldier: 3 } })
    api.advance(10)
    expect((await mapOf(api)).tiles).toHaveLength(1)
    const before = await villageOf(api)

    const res = await api.post('/api/realm/world/reset', {}, 'admin')
    expect(res.status).toBe(200)
    const reset = (await res.json()) as { world: number; seed: number; villages: number }
    expect(reset).toMatchObject({ world: 1, villages: 2 })
    expect(reset.seed).not.toBe(0)
    expect(((await (await api.get('/api/realm/world')).json()) as { world: number }).world).toBe(1)

    // Les cases sont libérées, et la garnison d'Alice est dissoute.
    expect((await mapOf(api)).tiles).toEqual([])
    const alice = await villageOf(api)
    expect(alice).toMatchObject({ world: 1, seed: reset.seed, tiles: [], colonies: [] })
    expect(alice.army.soldier).toBe(0)
    expect(alice.ratesPerMinute.wood).toBeLessThan(before.ratesPerMinute.wood)

    // Les villages ont quitté la carte : chaque joueur doit rejoindre la partie.
    expect(alice).toMatchObject({ unplaced: true, home: null })
    expect(((await (await api.get('/api/map')).json()) as WorldMap).villages).toEqual([])
    const blocked = await api.post('/api/realm/village/expeditions', {
      tileId: TILE,
      units: { soldier: 1 },
    })
    expect(blocked.status).toBe(409)

    // L'armée restée au village de Nina est intacte.
    expect((await villageOf(api, NINA)).army.soldier).toBe(8)

    // Chaque joueur rejoint la partie : son village est placé, loin de l'autre.
    expect((await api.post('/api/realm/village/join', {})).status).toBe(200)
    expect((await api.post('/api/realm/village/join', {}, NINA)).status).toBe(200)
    expect((await api.post('/api/realm/village/join', {})).status).toBe(409)
    const joined = await villageOf(api)
    expect(joined.unplaced).toBe(false)
    expect(joined.home).not.toEqual(before.home)

    // La carte présente les villages à leur nouvelle case, loin l'un de l'autre.
    const world = (await (await api.get('/api/map')).json()) as WorldMap
    const nina = await villageOf(api, NINA)
    expect(world.villages.find((v) => v.playerId === 'alice')).toMatchObject(joined.home ?? {})
    expect(world.villages.find((v) => v.playerId === NINA)).toMatchObject(nina.home ?? {})
    expect(hexDistance(joined.home as Hex, nina.home as Hex)).toBeGreaterThanOrEqual(8)

    // Une expédition sur la nouvelle carte s'établit sur une case productive de ce terrain.
    const home = joined.home as Hex
    let target: Hex | null = null
    for (let y = home.y - 3; y <= home.y + 3 && !target; y++) {
      for (let x = home.x - 3; x <= home.x + 3 && !target; x++) {
        const hex = { x, y }
        const d = hexDistance(home, hex)
        if (
          d > 0 &&
          d <= 3 &&
          isClaimable(hex, reset.seed) &&
          shortestPath(home, hex, (h) => canEnter(h, 0, reset.seed))
        )
          target = hex
      }
    }
    expect(target).not.toBeNull()
    const tileId = `${target?.x}-${target?.y}`
    await api.post('/api/realm/village/upgrade', { building: 'barracks' })
    api.advance(30)
    await api.post('/api/realm/village/train', { unit: 'soldier', count: 1 })
    api.advance(10)
    expect(
      (await api.post('/api/realm/village/expeditions', { tileId, units: { soldier: 1 } })).status,
    ).toBe(201)
    api.advance(10)
    expect((await mapOf(api)).tiles).toMatchObject([{ tileId, ownerId: 'alice' }])
    expect((await villageOf(api)).tiles).toMatchObject([
      { tileId, yield: yieldOf(target as Hex, reset.seed) },
    ])
  })

  it('fonde les nouveaux villages sur la nouvelle carte', async () => {
    const api = await createTestApi()
    await api.post('/api/realm/village', { name: 'Valombre' })
    const { seed } = (await (await api.post('/api/realm/world/reset', {}, 'admin')).json()) as {
      seed: number
    }
    await api.post('/api/realm/village', { name: 'Brumeval' }, 'bob')
    expect(await villageOf(api, 'bob')).toMatchObject({ world: 1, seed })
  })
})
