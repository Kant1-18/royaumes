import { describe, expect, it } from 'vitest'
import type { VillageView } from '@/modules/realm/contracts'
import type { TerritoryMap } from '@/modules/territory/contracts'
import { createTestApi } from './testing'

type TestApi = Awaited<ReturnType<typeof createTestApi>>

// Case de forêt à portée des villages d'Alice et de Nina.
const TILE = '32-14'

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
    await arm(api, 'nina', 'Brumeval', 8)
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
          'nina',
        )
      ).status,
    ).toBe(201)
    api.advance(10)
    expect((await mapOf(api)).tiles).toMatchObject([{ tileId: TILE, ownerId: 'nina' }])

    const after = await villageOf(api)
    expect(after.ratesPerMinute.wood).toBe(woodBefore)
    expect(after.tiles).toEqual([])
    expect(after.reports[0]).toMatchObject({ tileId: TILE, role: 'defense', outcome: 'defeat' })
    const nina = await villageOf(api, 'nina')
    expect(nina.reports[0]).toMatchObject({ tileId: TILE, role: 'attack', outcome: 'victory' })
  })

  it('rappelle une garnison, dont les unités rentrent au village', async () => {
    const api = await createTestApi()
    await arm(api, 'alice', 'Valombre', 4)
    api.advance(5)
    await api.post('/api/realm/village/expeditions', { tileId: TILE, units: { soldier: 4 } })
    api.advance(10)
    expect((await villageOf(api)).army.soldier).toBe(0)

    expect((await api.post(`/api/territory/tiles/${TILE}/recall`, {}, 'nina')).status).toBe(403)
    expect((await api.post(`/api/territory/tiles/${TILE}/recall`, {})).status).toBe(200)
    expect((await mapOf(api)).tiles).toEqual([])

    api.advance(10)
    const alice = await villageOf(api)
    expect(alice.army.soldier).toBe(4)
    expect(alice.tiles).toEqual([])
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
