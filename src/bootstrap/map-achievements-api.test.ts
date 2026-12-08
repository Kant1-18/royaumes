import { describe, expect, it } from 'vitest'
import type { AchievementList } from '@/modules/achievements/contracts'
import type { WorldMap } from '@/modules/map/contracts'
import { coordinatesOf } from '@/modules/realm/contracts'
import { createTestApi } from './testing'

type TestApi = Awaited<ReturnType<typeof createTestApi>>

const mapOf = async (api: TestApi, player = 'alice') =>
  (await (await api.get('/api/map', player)).json()) as WorldMap

const achievementsOf = async (api: TestApi, player = 'alice') =>
  (await (await api.get('/api/achievements', player)).json()) as AchievementList

describe('API de la carte', () => {
  it('refuse une requête anonyme (401)', async () => {
    const api = await createTestApi()
    expect((await api.get('/api/map', null)).status).toBe(401)
    expect((await api.post('/api/map/presence', {}, null)).status).toBe(401)
  })

  it('présente le village du joueur, et ceux des seuls joueurs connectés', async () => {
    const api = await createTestApi()
    await api.post('/api/realm/village', { name: 'Valombre' })
    await api.post('/api/realm/village', { name: 'Rochebrune' }, 'bob')
    await api.post('/api/realm/village', { name: 'Hautepierre' }, 'carol')

    // Seul Bob a signalé sa présence.
    expect((await api.post('/api/map/presence', {}, 'bob')).status).toBe(204)
    const map = await mapOf(api)
    expect(map.villages.map((v) => v.playerId).sort()).toEqual(['alice', 'bob'])
    expect(map.villages.find((v) => v.playerId === 'alice')).toMatchObject({
      name: 'Valombre',
      me: true,
      levels: 2,
      ...coordinatesOf('alice'),
    })
    expect(map.villages.find((v) => v.playerId === 'bob')).toMatchObject({ online: true })

    // Sans nouveau signal, Bob disparaît de la carte au bout de deux minutes.
    api.advance(3)
    expect((await mapOf(api)).villages.map((v) => v.playerId)).toEqual(['alice'])
  })
})

describe('API des succès', () => {
  it('débloque les succès à partir des événements du journal', async () => {
    const api = await createTestApi()
    const before = await achievementsOf(api)
    expect(before.achievements.every((a) => a.unlockedAt === null)).toBe(true)

    await api.post('/api/realm/village', { name: 'Valombre' })
    const after = await achievementsOf(api)
    const founder = after.achievements.find((a) => a.id === 'founder')
    expect(founder).toMatchObject({ progress: 1, threshold: 1 })
    expect(founder?.unlockedAt).not.toBeNull()
    expect(after.achievements.find((a) => a.id === 'builder')).toMatchObject({
      progress: 0,
      unlockedAt: null,
    })
    // Les succès d'un joueur ne sont pas ceux d'un autre.
    const bob = await achievementsOf(api, 'bob')
    expect(bob.achievements.find((a) => a.id === 'founder')?.unlockedAt).toBeNull()
  })
})
