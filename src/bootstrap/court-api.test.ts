import { describe, expect, it } from 'vitest'
import {
  CLAIM_PRESTIGE,
  type DiplomacyView,
  ENFORCE_SCORE,
  UNJUST_WAR_PRESTIGE,
} from '@/modules/diplomacy/contracts'
import type { SeatView } from '@/modules/games/contracts'
import { REALM_TOPICS, type VillageView } from '@/modules/realm/contracts'
import { createEventStore, type NewEvent } from '@/platform/event-store/event-store'
import { createTestApi } from './testing'

type TestApi = Awaited<ReturnType<typeof createTestApi>>
const T0 = Date.UTC(2026, 0, 1)

function call(
  api: TestApi,
  method: string,
  path: string,
  user: string,
  game: string,
  body?: unknown,
) {
  return api.api.request(path, {
    method,
    headers: {
      'x-test-user': user,
      'content-type': 'application/json',
      cookie: `royaumes-partie=${game}`,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

/** Ajoute des événements au village d'un siège, comme s'ils s'étaient produits. */
async function append(api: TestApi, seat: string, events: unknown[]) {
  const store = createEventStore(api.db)
  const stream = `village-${seat}`
  await store.append(stream, (await store.read(stream)).length, events as NewEvent[])
}

const prestige = (amount: number) => ({
  type: 'StandingAdjusted',
  data: { prestige: amount, piety: 0, reason: 'Test', at: T0 },
})

/** Partie aux règles féodales : Alice, et Bob, qui tient un bourg. */
async function setup() {
  const api = await createTestApi()
  const created = await call(api, 'POST', '/api/games', 'alice', '', {
    name: 'Cour',
    maxPlayers: 4,
    durationDays: 14,
    victories: ['prestige'],
    villageName: 'Valombre',
    lifestyle: 'martial',
  })
  const { seat } = (await created.json()) as { seat: SeatView }
  const game = seat.gameId
  await call(api, 'POST', `/api/games/${game}/join`, 'bob', '', {
    villageName: 'Brumeval',
    lifestyle: 'stewardship',
  })
  const alice = seat.seatId
  const bob = `${game}~bob`
  const bobView = (
    (await (await call(api, 'GET', '/api/realm/village', 'bob', game)).json()) as {
      view: VillageView
    }
  ).view
  const home = bobView.home as { x: number; y: number }
  const borough = `${home.x}-${home.y + 4}`
  await append(api, bob, [
    {
      type: 'ColonyFounded',
      data: { colonyId: 'b1', name: 'Hautbourg', tileId: borough, cost: {}, at: T0 },
    },
    {
      type: 'SiteUnified',
      data: { unificationId: 'u1', site: borough, kind: 'colony', rank: 3, at: T0 },
    },
  ])
  return { api, game, alice, bob, borough }
}

const viewOf = async (res: Response) => {
  const body = (await res.json()) as { view: DiplomacyView; error?: { code: string } }
  if (!res.ok) throw new Error(body.error?.code)
  return body.view
}

describe('Règles féodales : revendications et guerres', () => {
  it('prendre une ville demande une guerre, que fonde une revendication forgée', async () => {
    const { api, game, alice, bob, borough } = await setup()
    // Sans guerre, la conquête du bourg est refusée.
    const raid = await call(api, 'POST', '/api/realm/village/raids', 'alice', game, {
      targetId: bob,
      units: { soldier: 1 },
      site: borough,
      conquest: true,
    })
    expect((await raid.json()).error.code).toBe('WAR_REQUIRED')

    // Une revendication coûte du prestige.
    const poor = await call(api, 'POST', '/api/diplomacy/claims', 'alice', game, {
      target: bob,
      site: borough,
    })
    expect((await poor.json()).error.code).toBe('NOT_ENOUGH_PRESTIGE')
    await append(api, alice, [prestige(CLAIM_PRESTIGE + 10)])
    let view = await viewOf(
      await call(api, 'POST', '/api/diplomacy/claims', 'alice', game, {
        target: bob,
        site: borough,
      }),
    )
    const claim = view.court?.claims[0]
    expect(claim).toMatchObject({ site: borough, siteName: 'Hautbourg', status: 'forging' })

    // La conquête attend la revendication prête.
    const early = await call(api, 'POST', '/api/diplomacy/wars', 'alice', game, {
      target: bob,
      goal: 'conquest',
      claimId: claim?.id,
    })
    expect((await early.json()).error.code).toBe('CLAIM_REQUIRED')
    api.advance(24 * 60)
    view = await viewOf(
      await call(api, 'POST', '/api/diplomacy/wars', 'alice', game, {
        target: bob,
        goal: 'conquest',
        claimId: claim?.id,
      }),
    )
    const war = view.court?.wars[0]
    expect(war).toMatchObject({ goal: 'conquest', site: borough, score: 0, attacker: alice })

    // Les batailles font le score ; à ENFORCE_SCORE, Alice impose la paix et prend le bourg.
    const court = await call(api, 'POST', `/api/diplomacy/wars/${war?.id}/enforce`, 'alice', game)
    expect((await court.json()).error.code).toBe('SCORE_TOO_LOW')
    // Des raids gagnés (Bob n'a aucune troupe) : chacun arrive à son village et y livre bataille.
    const store = createEventStore(api.db)
    for (let i = 0; i < ENFORCE_SCORE / 10; i++) {
      const stream = `village-${alice}`
      await store.append(
        stream,
        (await store.read(stream)).length,
        [prestige(0) as unknown as NewEvent],
        [
          {
            topic: REALM_TOPICS.raid,
            payload: {
              raidId: `raid-${i}`,
              attackerId: alice,
              attackerName: 'Valombre',
              defenderId: bob,
              units: { knight: 5 },
            },
          },
        ],
      )
    }
    api.advance(24 * 60)
    for (let i = 0; i < 6; i++) await call(api, 'GET', '/api/territory', 'alice', game)
    view = await viewOf(await call(api, 'GET', '/api/diplomacy', 'alice', game))
    expect(view.court?.wars[0]?.score).toBeGreaterThanOrEqual(ENFORCE_SCORE)
    view = await viewOf(
      await call(api, 'POST', `/api/diplomacy/wars/${war?.id}/enforce`, 'alice', game),
    )
    expect(view.court?.wars[0]).toMatchObject({ outcome: 'victory' })
    for (let i = 0; i < 4; i++) await call(api, 'GET', '/api/territory', 'alice', game)
    const village = (
      (await (await call(api, 'GET', '/api/realm/village', 'alice', game)).json()) as {
        view: VillageView
      }
    ).view
    expect(village.colonies.map((c) => c.tileId)).toContain(borough)
    // Une trêve suit la guerre.
    expect(view.court?.truces.map((t) => t.seat)).toContain(bob)
  })

  it('une guerre sans revendication coûte du prestige ; la soumission fait un vassal', async () => {
    const { api, game, alice, bob } = await setup()
    await append(api, alice, [prestige(UNJUST_WAR_PRESTIGE)])
    let view = await viewOf(
      await call(api, 'POST', '/api/diplomacy/wars', 'alice', game, {
        target: bob,
        goal: 'vassalize',
      }),
    )
    const war = view.court?.wars[0]
    expect(view.court?.prestige).toBe(0)
    // Bob capitule : il devient vassal d'Alice.
    await viewOf(await call(api, 'POST', `/api/diplomacy/wars/${war?.id}/capitulate`, 'bob', game))
    view = await viewOf(await call(api, 'GET', '/api/diplomacy', 'alice', game))
    expect(view.treaties.find((t) => t.kind === 'vassalage')).toMatchObject({
      status: 'active',
      from: alice,
      to: bob,
    })
  })

  it('un comte exige un tribut ; refusé, il donne une revendication', async () => {
    const { api, game, alice, bob } = await setup()
    // Bob, comte (un bourg), exige un tribut d'Alice, sans titre.
    const refused = await call(api, 'POST', '/api/diplomacy/demands', 'alice', game, {
      target: bob,
    })
    expect((await refused.json()).error.code).toBe('TITLE_REQUIRED')
    await append(api, bob, [prestige(100)])
    await viewOf(await call(api, 'POST', '/api/diplomacy/demands', 'bob', game, { target: alice }))
    const mine = await viewOf(await call(api, 'GET', '/api/diplomacy', 'alice', game))
    const demand = mine.court?.demands[0]
    expect(demand).toMatchObject({ from: bob, status: 'pending' })
    await viewOf(
      await call(api, 'POST', `/api/diplomacy/demands/${demand?.id}/refuse`, 'alice', game),
    )
    const theirs = await viewOf(await call(api, 'GET', '/api/diplomacy', 'bob', game))
    expect(theirs.court?.claims[0]).toMatchObject({ target: alice, status: 'ready' })
  })

  it('un vassal aussi puissant que son suzerain se révolte ; victorieux, il est libre', async () => {
    const { api, game, alice, bob } = await setup()
    await call(api, 'POST', '/api/diplomacy', 'alice', game, {
      to: bob,
      kind: 'vassalage',
      terms: { tribute: 0.2, ost: true, protection: false },
    })
    const offer = (await viewOf(await call(api, 'GET', '/api/diplomacy', 'bob', game))).treaties[0]
    expect(offer?.terms).toEqual({ tribute: 0.2, ost: true, protection: false })
    let view = await viewOf(
      await call(api, 'POST', `/api/diplomacy/${offer?.id}/accept`, 'bob', game),
    )
    // Bob tient un bourg, Alice aucun : il peut se révolter.
    expect(view.treaties[0]?.canRevolt).toBe(true)
    view = await viewOf(await call(api, 'POST', `/api/diplomacy/${offer?.id}/revolt`, 'bob', game))
    const war = view.court?.wars[0]
    expect(war).toMatchObject({ goal: 'independence', attacker: bob, defender: alice })
    expect(view.treaties[0]?.status).toBe('contested')
    await viewOf(
      await call(api, 'POST', `/api/diplomacy/wars/${war?.id}/capitulate`, 'alice', game),
    )
    view = await viewOf(await call(api, 'GET', '/api/diplomacy', 'bob', game))
    expect(view.treaties[0]).toMatchObject({ status: 'broken', perjury: false })
  })

  it('un traité recalcule les routes commerciales, qui rapportent de l’or', async () => {
    const { api, game, bob } = await setup()
    // Une colonie voisine de la capitale de Bob, sur le même continent : une route intérieure
    // existe quelle que soit la carte tirée.
    const home = (
      (await (await call(api, 'GET', '/api/realm/village', 'bob', game)).json()) as {
        view: VillageView
      }
    ).view.home as { x: number; y: number }
    await append(api, bob, [
      {
        type: 'ColonyFounded',
        data: {
          colonyId: 'c2',
          name: 'Prévôté',
          tileId: `${home.x + 1}-${home.y}`,
          cost: {},
          at: T0,
        },
      },
    ])
    await call(api, 'POST', '/api/diplomacy', 'alice', game, { to: bob, kind: 'commerce' })
    const offer = (await viewOf(await call(api, 'GET', '/api/diplomacy', 'bob', game))).treaties[0]
    const view = await viewOf(
      await call(api, 'POST', `/api/diplomacy/${offer?.id}/accept`, 'bob', game),
    )
    // Bob a une capitale et un bourg : au moins une route, intérieure ou vers Alice.
    expect(view.court?.routes.length).toBeGreaterThan(0)
    const village = (
      (await (await call(api, 'GET', '/api/realm/village', 'bob', game)).json()) as {
        view: VillageView
      }
    ).view
    expect(village.trade?.routes.length).toBeGreaterThan(0)
    expect(village.trade?.goldPerMinute).toBeGreaterThan(0)
  })
})
