import { describe, expect, it } from 'vitest'
import type { GameView, SeatView } from '@/modules/games/contracts'
import { createEventStore, type NewEvent } from '@/platform/event-store/event-store'
import { createTestApi, TEST_CRON_SECRET } from './testing'

type TestApi = Awaited<ReturnType<typeof createTestApi>>
const call = (
  api: TestApi,
  method: string,
  path: string,
  user: string,
  game?: string,
  body?: unknown,
) =>
  api.api.request(path, {
    method,
    headers: {
      'x-test-user': user,
      'content-type': 'application/json',
      ...(game ? { cookie: `royaumes-partie=${game}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

describe('Victoire scientifique', () => {
  it('le Grand Projet achevé clôt la partie au battement suivant', async () => {
    const api = await createTestApi()
    const created = await call(api, 'POST', '/api/games', 'alice', undefined, {
      name: 'Course',
      maxPlayers: 4,
      durationDays: 14,
      victories: ['science', 'prestige'],
      villageName: 'Valombre',
      lifestyle: 'learning',
    })
    const { seat } = (await created.json()) as { seat: SeatView }
    await call(api, 'POST', `/api/games/${seat.gameId}/join`, 'bob', undefined, {
      villageName: 'Brumeval',
      lifestyle: 'martial',
    })
    const store = createEventStore(api.db)
    const stream = `village-${seat.seatId}`
    const at = Date.UTC(2026, 0, 1)
    await store.append(stream, (await store.read(stream)).length, [
      {
        type: 'ResourcesDeposited',
        data: {
          transferId: 'x',
          resources: { wood: 1e6, stone: 1e6, gold: 1e6, food: 1e6, iron: 1e6 },
          at,
        },
      },
      ...[1, 2, 3, 4].map((era) => ({
        type: 'EraAdvanced',
        data: { era, science: 0, cost: {}, at },
      })),
      // La dernière ère, avec le Savoir d'avance qu'il faut au Grand Projet.
      { type: 'EraAdvanced', data: { era: 5, science: -40_000, cost: {}, at } },
      {
        type: 'SiteUnified',
        data: { unificationId: 'u', site: 'x', kind: 'village', rank: 1, stage: 1, reach: 4, at },
      },
    ] as unknown as NewEvent[])
    const done = await call(
      api,
      'POST',
      '/api/realm/village/decisions/grand_project',
      'alice',
      seat.gameId,
    )
    expect(done.status, await done.clone().text()).toBe(200)
    api.advance(6)
    const pulse = await api.api.request('/api/cron/pulse', {
      headers: { authorization: `Bearer ${TEST_CRON_SECRET}` },
    })
    expect(pulse.status).toBe(200)
    const current = (await (
      await call(api, 'GET', '/api/games/current', 'bob', seat.gameId)
    ).json()) as {
      game: GameView
    }
    expect(current.game).toMatchObject({
      status: 'ended',
      outcome: { victory: 'science', winners: ['Valombre'] },
    })
  })

  it('le Grand Projet n’est proposé que si la victoire scientifique compte', async () => {
    const api = await createTestApi()
    const created = await call(api, 'POST', '/api/games', 'alice', undefined, {
      name: 'Sans science',
      maxPlayers: 4,
      durationDays: 14,
      victories: ['prestige'],
      villageName: 'Valombre',
      lifestyle: 'learning',
    })
    const { seat } = (await created.json()) as { seat: SeatView }
    const view = (
      (await (await call(api, 'GET', '/api/realm/village', 'alice', seat.gameId)).json()) as {
        view: { decisions: { id: string }[] }
      }
    ).view
    expect(view.decisions.map((d) => d.id)).not.toContain('grand_project')
    expect(view.decisions.map((d) => d.id)).not.toContain('holy_city')
    const refused = await call(
      api,
      'POST',
      '/api/realm/village/decisions/grand_project',
      'alice',
      seat.gameId,
    )
    expect((await refused.json()).error.code).toBe('VICTORY_INACTIVE')
  })
})
