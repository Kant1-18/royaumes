import { describe, expect, it } from 'vitest'
import type { DiplomacyView } from '@/modules/diplomacy/contracts'
import type { SeatView } from '@/modules/games/contracts'
import type { VillageView } from '@/modules/realm/contracts'
import { createTestApi } from './testing'

type TestApi = Awaited<ReturnType<typeof createTestApi>>

function call(
  api: TestApi,
  method: string,
  path: string,
  user: string,
  game?: string,
  body?: unknown,
) {
  return api.api.request(path, {
    method,
    headers: {
      'x-test-user': user,
      'content-type': 'application/json',
      ...(game ? { cookie: `royaumes-partie=${game}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

/** Partie d'Alice (Intendance), rejointe par Bob (Diplomatie). */
async function setup() {
  const api = await createTestApi()
  const created = await call(api, 'POST', '/api/games', 'alice', undefined, {
    name: 'Cour',
    maxPlayers: 4,
    durationDays: 7,
    victories: ['prestige'],
    villageName: 'Valombre',
    lifestyle: 'stewardship',
  })
  const { seat } = (await created.json()) as { seat: SeatView }
  await call(api, 'POST', `/api/games/${seat.gameId}/join`, 'bob', undefined, {
    villageName: 'Brumeval',
    lifestyle: 'diplomacy',
  })
  return { api, game: seat.gameId, alice: seat.seatId, bob: `${seat.gameId}~bob` }
}

const viewOf = async (res: Response) => ((await res.json()) as { view: DiplomacyView }).view

describe('Diplomatie', () => {
  it('propose, accepte, et applique un traité de commerce', async () => {
    const { api, game, alice, bob } = await setup()
    // Les terres de départ, revendiquées à la fondation, comptent avant la mesure.
    await call(api, 'GET', '/api/territory', 'alice', game)
    const before = (
      (await (await call(api, 'GET', '/api/realm/village', 'alice', game)).json()) as {
        view: VillageView
      }
    ).view.ratesPerMinute.wood

    const proposed = await call(api, 'POST', '/api/diplomacy', 'alice', game, {
      to: bob,
      kind: 'commerce',
    })
    expect(proposed.status).toBe(201)
    const bobView = await viewOf(await call(api, 'GET', '/api/diplomacy', 'bob', game))
    // Le mode de vie Diplomatie accorde deux traités de plus.
    expect(bobView.limit).toBe(5)
    const offer = bobView.treaties[0]
    expect(offer).toMatchObject({ kind: 'commerce', status: 'proposed', from: alice })
    // Le proposant ne peut pas accepter sa propre proposition.
    expect(
      (await call(api, 'POST', `/api/diplomacy/${offer?.id}/accept`, 'alice', game)).status,
    ).toBe(403)
    const accepted = await call(api, 'POST', `/api/diplomacy/${offer?.id}/accept`, 'bob', game)
    expect(accepted.status).toBe(200)
    expect((await viewOf(accepted)).treaties[0]?.status).toBe('active')

    const after = (
      (await (await call(api, 'GET', '/api/realm/village', 'alice', game)).json()) as {
        view: VillageView
      }
    ).view.ratesPerMinute.wood
    expect(after).toBeCloseTo(before * 1.05)
  })

  it('interdit les raids sous un pacte, et fait un parjure de qui le rompt trop tôt', async () => {
    const { api, game, bob } = await setup()
    await call(api, 'POST', '/api/diplomacy', 'alice', game, { to: bob, kind: 'non_aggression' })
    const id = (await viewOf(await call(api, 'GET', '/api/diplomacy', 'bob', game))).treaties[0]?.id
    await call(api, 'POST', `/api/diplomacy/${id}/accept`, 'bob', game)

    // Le pacte interdit le raid.
    api.advance(49 * 60)
    const raid = await call(api, 'POST', '/api/realm/village/raids', 'alice', game, {
      targetId: bob,
      units: { soldier: 1 },
    })
    expect(raid.status).toBe(409)
    expect((await raid.json()).error.code).toBe('TREATY')

    const broken = await call(api, 'POST', `/api/diplomacy/${id}/break`, 'alice', game)
    expect(((await broken.json()) as { perjury: boolean }).perjury).toBe(true)
    const alice = await viewOf(await call(api, 'GET', '/api/diplomacy', 'alice', game))
    expect(alice.perjuredUntil).not.toBeNull()
    const again = await call(api, 'POST', '/api/diplomacy', 'alice', game, {
      to: bob,
      kind: 'commerce',
    })
    expect(again.status).toBe(409)
  })

  it('verse le tribut du vassal à son suzerain, une fois par jour', async () => {
    const { api, game, bob } = await setup()
    await call(api, 'POST', '/api/diplomacy', 'alice', game, { to: bob, kind: 'vassalage' })
    const id = (await viewOf(await call(api, 'GET', '/api/diplomacy', 'bob', game))).treaties[0]?.id
    await call(api, 'POST', `/api/diplomacy/${id}/accept`, 'bob', game)
    // Le vassal amasse d'abord quelques ressources.
    api.advance(600)
    // Seul le suzerain perçoit le tribut.
    expect((await call(api, 'POST', `/api/diplomacy/${id}/tribute`, 'bob', game)).status).toBe(403)
    const paid = await call(api, 'POST', `/api/diplomacy/${id}/tribute`, 'alice', game)
    expect(paid.status).toBe(200)
    const { wood = 0 } = ((await paid.json()) as { paid: { wood?: number } }).paid
    expect(wood).toBeGreaterThan(0)
    expect((await call(api, 'POST', `/api/diplomacy/${id}/tribute`, 'alice', game)).status).toBe(
      409,
    )
  })
})
