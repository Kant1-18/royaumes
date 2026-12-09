import { describe, expect, it } from 'vitest'
import type { WorldMap } from '@/modules/map/contracts'
import type { VillageView } from '@/modules/realm/contracts'
import type { TerritoryMap } from '@/modules/territory/contracts'
import { createTestApi } from './testing'

type TestApi = Awaited<ReturnType<typeof createTestApi>>

// Les villages sont placés à l'écart les uns des autres. Le joueur rival a un identifiant
// choisi pour que son village s'élève assez près de celui d'Alice : la forêt TILE est à portée
// des deux villages.
const NINA = 'rival241'
const TILE = '35-7'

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

  it('rappelle une garnison, dont les unités rentrent au village', async () => {
    const api = await createTestApi()
    await arm(api, 'alice', 'Valombre', 4)
    api.advance(5)
    await api.post('/api/realm/village/expeditions', { tileId: TILE, units: { soldier: 4 } })
    api.advance(10)
    expect((await villageOf(api)).army.soldier).toBe(0)

    expect((await api.post(`/api/territory/tiles/${TILE}/recall`, {}, NINA)).status).toBe(403)
    expect((await api.post(`/api/territory/tiles/${TILE}/recall`, {})).status).toBe(200)
    expect((await mapOf(api)).tiles).toEqual([])

    api.advance(10)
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
