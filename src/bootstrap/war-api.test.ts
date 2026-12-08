import { describe, expect, it } from 'vitest'
import type { VillageView } from '@/modules/realm/contracts'
import { createTestApi } from './testing'

type TestApi = Awaited<ReturnType<typeof createTestApi>>

/** Vue du village d'un joueur ; la consultation distribue aussi la boîte d'envoi. */
async function villageOf(api: TestApi, player = 'alice'): Promise<VillageView> {
  return ((await (await api.get('/api/realm/village', player)).json()) as { view: VillageView })
    .view
}

/**
 * Application de test où Alice a bâti une ferme, une caserne et une fonderie, puis entraîné
 * huit soldats ; Bob a seulement fondé son village.
 */
async function armed() {
  const api = await createTestApi()
  await api.post('/api/realm/village', { name: 'Valombre' })
  await api.post('/api/realm/village', { name: 'Rochebrune' }, 'bob')
  api.advance(10)
  expect((await api.post('/api/realm/village/upgrade', { building: 'farm' })).status).toBe(200)
  api.advance(10)
  expect((await api.post('/api/realm/village/upgrade', { building: 'barracks' })).status).toBe(200)
  expect((await api.post('/api/realm/village/upgrade', { building: 'smelter' })).status).toBe(200)
  api.advance(30)
  const train = await api.post('/api/realm/village/train', { unit: 'soldier', count: 8 })
  expect(train.status).toBe(200)
  api.advance(3)
  return api
}

describe('API de la guerre', () => {
  it("refuse d'entraîner des unités sans caserne (409)", async () => {
    const api = await createTestApi()
    await api.post('/api/realm/village', { name: 'Valombre' })
    const res = await api.post('/api/realm/village/train', { unit: 'soldier', count: 1 })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toEqual({
      code: 'BARRACKS_REQUIRED',
      unit: 'soldier',
      level: 1,
    })
  })

  it('refuse une attaque contre un village inconnu (404)', async () => {
    const api = await armed()
    const res = await api.post('/api/realm/village/raids', {
      targetId: 'personne',
      units: { soldier: 2 },
    })
    expect(res.status).toBe(404)
    expect((await res.json()).error.code).toBe('TARGET_NOT_FOUND')
  })

  it("livre la bataille à l'arrivée de l'armée, puis la ramène avec son butin", async () => {
    const api = await armed()
    expect((await villageOf(api)).army.soldier).toBe(8)

    const res = await api.post('/api/realm/village/raids', {
      targetId: 'bob',
      units: { soldier: 8 },
    })
    expect(res.status).toBe(201)
    const launched = ((await res.json()) as { view: VillageView }).view
    expect(launched.army.soldier).toBe(0)
    expect(launched.campaigns).toMatchObject([{ targetId: 'bob', targetName: 'Rochebrune' }])

    // Le trajet le plus long sur la carte dure moins de six minutes pour des soldats.
    api.advance(6)
    await villageOf(api)
    const bob = await villageOf(api, 'bob')
    expect(bob.reports).toMatchObject([
      { role: 'defense', opponentId: 'alice', opponentName: 'Valombre', outcome: 'defeat' },
    ])

    api.advance(6)
    const alice = await villageOf(api)
    expect(alice.campaigns).toEqual([])
    expect(alice.reports).toMatchObject([
      { role: 'attack', opponentId: 'bob', opponentName: 'Rochebrune', outcome: 'victory' },
    ])
    expect(alice.army.soldier).toBe(8 - alice.reports[0].losses.soldier)
    expect(alice.reports[0].loot).toEqual(bob.reports[0].loot)
    expect(Object.keys(alice.reports[0].loot).length).toBeGreaterThan(0)
  })
})
