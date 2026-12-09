import { describe, expect, it } from 'vitest'
import type { RankingEntry } from '@/modules/ranking/contracts'
import { createTestApi } from './testing'

type TestApi = Awaited<ReturnType<typeof createTestApi>>

/** Lignes du classement, telles que l'API les renvoie. */
async function ranking({ get }: TestApi) {
  const res = await get('/api/ranking/players')
  return ((await res.json()) as { entries: RankingEntry[] }).entries
}

describe('API du module Classement', () => {
  it('refuse une requête anonyme (401)', async () => {
    const api = await createTestApi()
    expect((await api.get('/api/ranking/players', null)).status).toBe(401)
  })

  it("présente l'activité enregistrée par le Village", async () => {
    const api = await createTestApi()
    // Fondation, puis une amélioration une heure plus tard.
    await api.post('/api/realm/village', { name: 'Valombre' })
    api.advance(60)
    await api.post('/api/realm/village/upgrade', { building: 'sawmill' })

    expect(await ranking(api)).toEqual([
      {
        rank: 1,
        playerId: 'alice',
        label: 'Valombre',
        score: 5,
        nobility: 0,
        tiles: 0,
        colonies: 0,
        upgrades: 1,
        raidsWon: 0,
      },
    ])
  })

  it('annonce sur son canal les événements du classement, sans leurs données', async () => {
    const api = await createTestApi()
    await api.post('/api/realm/village', { name: 'Valombre' })

    const res = await api.get('/api/stream/ranking/events?after=0')
    const { events } = (await res.json()) as { events: { type: string }[] }
    expect(events.map((event) => event.type)).toEqual(['VillageFounded'])
    expect(JSON.stringify(events)).not.toContain('Valombre')
  })

  it("ne compte qu'une fois chaque événement, quel que soit le nombre de consultations", async () => {
    const api = await createTestApi()
    await api.post('/api/realm/village', { name: 'Valombre' })
    api.advance(60)
    await api.post('/api/realm/village/upgrade', { building: 'sawmill' })

    const first = await ranking(api)
    const second = await ranking(api)
    expect(second).toEqual(first)
    expect(second[0].upgrades).toBe(1)
  })
})
