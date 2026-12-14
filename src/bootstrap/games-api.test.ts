import { describe, expect, it } from 'vitest'
import type { GameView, SeatView } from '@/modules/games/contracts'
import type { WorldMap } from '@/modules/map/contracts'
import { hexDistance, hexOf, type VillageView } from '@/modules/realm/contracts'
import type { TerritoryMap, UnificationStatus } from '@/modules/territory/contracts'
import { createEventStore, type NewEvent } from '@/platform/event-store/event-store'
import { createTestApi, TEST_CRON_SECRET } from './testing'

type TestApi = Awaited<ReturnType<typeof createTestApi>>

/** Requête d'un joueur dans une partie : la partie est désignée par son cookie. */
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

const seatInput = (villageName: string) => ({ villageName, lifestyle: 'martial' as const })

async function createGame(api: TestApi, user: string, name: string) {
  const res = await call(api, 'POST', '/api/games', user, undefined, {
    name,
    maxPlayers: 4,
    durationDays: 7,
    victories: ['prestige'],
    ...seatInput(`Village de ${user}`),
  })
  expect(res.status).toBe(201)
  // Le cookie de la partie est déposé par la réponse.
  expect(res.headers.get('set-cookie')).toContain('royaumes-partie=')
  return ((await res.json()) as { seat: SeatView }).seat
}

async function villageIn(api: TestApi, user: string, game: string) {
  const res = await call(api, 'GET', '/api/realm/village', user, game)
  return ((await res.json()) as { view: VillageView | null }).view
}

describe('Parties', () => {
  it('crée une partie, y fonde le village du créateur, et accueille un autre joueur', async () => {
    const api = await createTestApi()
    const seat = await createGame(api, 'alice', 'Première')
    expect(seat.seatId).toBe(`${seat.gameId}~alice`)
    const alice = await villageIn(api, 'alice', seat.gameId)
    expect(alice).toMatchObject({ name: 'Village de alice', world: 1 })
    expect(alice?.seed).toBeGreaterThanOrEqual(10_000_000)

    const joined = await call(
      api,
      'POST',
      `/api/games/${seat.gameId}/join`,
      'bob',
      undefined,
      seatInput('Brumeval'),
    )
    expect(joined.status).toBe(201)
    const again = await call(
      api,
      'POST',
      `/api/games/${seat.gameId}/join`,
      'bob',
      undefined,
      seatInput('Bis'),
    )
    expect(again.status).toBe(409)

    const games = (
      (await (await call(api, 'GET', '/api/games', 'carol')).json()) as {
        games: GameView[]
      }
    ).games
    expect(games).toMatchObject([{ name: 'Première', status: 'open', players: 2, mine: false }])
  })

  it('sépare les parties : villages, carte et raids', async () => {
    const api = await createTestApi()
    const one = await createGame(api, 'alice', 'Une')
    const two = await createGame(api, 'bob', 'Deux')
    await call(
      api,
      'POST',
      `/api/games/${one.gameId}/join`,
      'carol',
      undefined,
      seatInput('Cendrelac'),
    )

    // Alice ne voit que les villages de sa partie.
    const map = (await (await call(api, 'GET', '/api/map', 'alice', one.gameId)).json()) as WorldMap
    expect(map.villages.map((v) => v.name).sort()).toEqual(['Cendrelac', 'Village de alice'])
    // Sans siège dans la partie, rien n'est servi.
    expect((await call(api, 'GET', '/api/realm/village', 'alice', two.gameId)).status).toBe(409)
    expect((await call(api, 'GET', '/api/realm/village', 'alice')).status).toBe(200)

    // Un raid ne vise pas un village d'une autre partie.
    const raid = await call(api, 'POST', '/api/realm/village/raids', 'alice', one.gameId, {
      targetId: two.seatId,
      units: { soldier: 1 },
    })
    expect(raid.status).toBe(404)
  })

  it('isole les capitales par un écart de départ, sans paix de départ', async () => {
    const api = await createTestApi()
    const seat = await createGame(api, 'alice', 'Paix')
    await call(
      api,
      'POST',
      `/api/games/${seat.gameId}/join`,
      'carol',
      undefined,
      seatInput('Cendrelac'),
    )
    const alice = await villageIn(api, 'alice', seat.gameId)
    const carol = await villageIn(api, 'carol', seat.gameId)
    // Distance entre les deux capitales : au moins l'écart de départ.
    expect(alice?.home && carol?.home).toBeTruthy()
    if (alice?.home && carol?.home) {
      expect(hexDistance(alice.home, carol.home)).toBeGreaterThanOrEqual(12)
    }

    // Aucune paix de départ : seule l'armée manque pour attaquer dès le début.
    const raid = await call(api, 'POST', '/api/realm/village/raids', 'alice', seat.gameId, {
      targetId: `${seat.gameId}~carol`,
      units: { soldier: 1 },
    })
    expect((await raid.json()).error.code).toBe('NOT_ENOUGH_UNITS')
  })

  it('unifie le village en deux étapes : 4 cases pour baron, puis 6 pour vicomte', async () => {
    const api = await createTestApi()
    const seat = await createGame(api, 'alice', 'Titres')
    const alice = await villageIn(api, 'alice', seat.gameId)
    const home = `${alice?.home?.x}-${alice?.home?.y}`
    const status = (await (
      await call(api, 'GET', `/api/territory/unification/${home}`, 'alice', seat.gameId)
    ).json()) as { unification: UnificationStatus }
    expect(status.unification).toMatchObject({
      kind: 'village',
      range: 4,
      stage: 0,
      unified: false,
    })
  })

  it('rend ses deux cases unifiées au village replacé après sa chute', async () => {
    const api = await createTestApi()
    const seat = await createGame(api, 'alice', 'Relève')
    const store = createEventStore(api.db)
    const stream = `village-${seat.seatId}`
    // La capitale tombe : le village quitte la carte.
    await store.append(stream, (await store.read(stream)).length, [
      {
        type: 'VillageConquered',
        data: {
          raidId: 'r1',
          site: '0-0',
          to: 'x',
          partial: true,
          rank: 0,
          at: Date.UTC(2026, 0, 1),
        },
      } as unknown as NewEvent,
    ])
    const join = await call(api, 'POST', '/api/realm/village/join', 'alice', seat.gameId, {})
    expect(join.status).toBe(200)
    const village = await villageIn(api, 'alice', seat.gameId)
    const home = village?.home
    if (!home) throw new Error('village non replacé')
    const map = (await (
      await call(api, 'GET', '/api/territory', 'alice', seat.gameId)
    ).json()) as TerritoryMap
    const around = map.tiles.filter(
      (t) => t.ownerId === seat.seatId && t.unified && hexDistance(hexOfTile(t.tileId), home) <= 2,
    )
    expect(around.length).toBeGreaterThan(10)
  })

  it('montre la composition des armées ennemies aux seuls espions (Intrigue)', async () => {
    const api = await createTestApi()
    const seat = await createGame(api, 'alice', 'Espions')
    await call(api, 'POST', `/api/games/${seat.gameId}/join`, 'bob', undefined, {
      villageName: 'Brumeval',
      lifestyle: 'intrigue',
    })
    await call(
      api,
      'POST',
      `/api/games/${seat.gameId}/join`,
      'carol',
      undefined,
      seatInput('Cendrelac'),
    )
    const startedAt = Date.UTC(2026, 0, 1)
    await createEventStore(api.db).append('march-m1', 0, [
      {
        type: 'MarchStarted',
        data: {
          expeditionId: 'm1',
          playerId: seat.seatId,
          playerName: 'Village de alice',
          tileId: '30-20',
          units: { soldier: 4, archer: 2 },
          path: ['31-20', '30-20'],
          stepMs: 60_000,
          startedAt,
          world: 1,
          at: startedAt,
        },
      } as unknown as NewEvent,
    ])
    const marchesOf = async (user: string) =>
      ((await (await call(api, 'GET', '/api/territory', user, seat.gameId)).json()) as TerritoryMap)
        .marches
    expect(await marchesOf('bob')).toMatchObject([{ units: 6, detail: { soldier: 4, archer: 2 } }])
    expect(await marchesOf('carol')).toMatchObject([{ units: 6, detail: null }])
    expect(await marchesOf('alice')).toMatchObject([{ detail: { soldier: 4, archer: 2 } }])
  })

  it('proclame le vainqueur au Prestige quand la partie arrive à son terme', async () => {
    const api = await createTestApi()
    const seat = await createGame(api, 'alice', 'Courte')
    await call(
      api,
      'POST',
      `/api/games/${seat.gameId}/join`,
      'bob',
      undefined,
      seatInput('Brumeval'),
    )
    // Alice bâtit sa scierie offerte, sur l'une de ses terres de départ : son score dépasse
    // celui de Bob.
    await call(api, 'GET', '/api/territory', 'alice', seat.gameId)
    const village = await villageIn(api, 'alice', seat.gameId)
    let built = 0
    for (const tileId of village?.civ?.territory ?? []) {
      const res = await call(api, 'POST', '/api/realm/village/improvements', 'alice', seat.gameId, {
        building: 'sawmill',
        tileId,
      })
      if (res.status === 201) {
        built++
        break
      }
    }
    expect(built).toBe(1)
    const pulse = () =>
      api.api.request('/api/cron/pulse', {
        headers: { authorization: `Bearer ${TEST_CRON_SECRET}` },
      })
    await pulse()
    const before = (await (
      await call(api, 'GET', '/api/games/current', 'alice', seat.gameId)
    ).json()) as {
      game: GameView
    }
    expect(before.game.outcome).toBeNull()

    // Sept jours plus tard, la partie est terminée et le juge la clôt.
    api.advance(7 * 24 * 60 + 10)
    await pulse()
    const after = (await (
      await call(api, 'GET', '/api/games/current', 'bob', seat.gameId)
    ).json()) as {
      game: GameView
    }
    expect(after.game).toMatchObject({
      status: 'ended',
      outcome: { victory: 'prestige', winners: ['Village de alice'] },
    })
  })

  it('un administrateur règle une partie en cours, puis supprime la partie terminée', async () => {
    const api = await createTestApi()
    const seat = await createGame(api, 'admin', 'Réglée')
    const path = `/api/admin/games/${seat.gameId}`
    // Réservé aux administrateurs.
    expect((await call(api, 'PATCH', path, 'alice', undefined, { name: 'X' })).status).toBe(403)
    const endsAt = Date.UTC(2026, 0, 20)
    const set = await call(api, 'PATCH', path, 'admin', undefined, {
      name: 'Grande guerre',
      maxPlayers: 6,
      endsAt,
      victories: ['science', 'economy'],
    })
    expect(set.status).toBe(200)
    const games = (await (await call(api, 'GET', '/api/games', 'alice')).json()) as {
      games: GameView[]
    }
    expect(games.games.find((g) => g.id === seat.gameId)).toMatchObject({
      name: 'Grande guerre',
      maxPlayers: 6,
      endsAt,
      victories: ['science', 'economy'],
    })
    // Une fin dans le passé est refusée ; une partie en cours ne se supprime pas.
    const past = await call(api, 'PATCH', path, 'admin', undefined, { endsAt: 1 })
    expect(past.status).toBe(422)
    expect((await call(api, 'DELETE', path, 'admin')).status).toBe(409)
    await call(api, 'POST', `${path}/end`, 'admin')
    expect((await call(api, 'DELETE', path, 'admin')).status).toBe(200)
    const after = (await (await call(api, 'GET', '/api/games', 'admin')).json()) as {
      games: GameView[]
    }
    expect(after.games.some((g) => g.id === seat.gameId)).toBe(false)
  })

  it('chaque seigneur arrive avec un blason tiré au sort, que la carte montre', async () => {
    const api = await createTestApi()
    const seat = await createGame(api, 'alice', 'Blasons')
    const village = (
      (await (await call(api, 'GET', '/api/realm/village', 'alice', seat.gameId)).json()) as {
        view: { style: { banner: string; emblem: string } }
      }
    ).view
    const map = (await (await call(api, 'GET', '/api/map', 'alice', seat.gameId)).json()) as {
      villages: { me: boolean; banner: string; emblem: string }[]
    }
    const mine = map.villages.find((v) => v.me)
    expect(mine).toMatchObject({ banner: village.style.banner, emblem: village.style.emblem })
  })

  it('montre aux seigneurs les conditions de victoire et leur course', async () => {
    const api = await createTestApi()
    const seat = await createGame(api, 'alice', 'Course')
    const res = await call(api, 'GET', `/api/games/${seat.gameId}/progress`, 'alice')
    expect(res.status).toBe(200)
    const { progress } = (await res.json()) as {
      progress: { victories: string[]; endsAt: number; lords: { seatId: string }[] }
    }
    expect(progress.victories).toEqual(['prestige'])
    expect(progress.lords.map((l) => l.seatId)).toContain(seat.seatId)
    // Un joueur hors de la partie ne la voit pas.
    expect((await call(api, 'GET', `/api/games/${seat.gameId}/progress`, 'bob')).status).toBe(404)
  })

  it('passe une partie close en consultation seule', async () => {
    const api = await createTestApi()
    const seat = await createGame(api, 'admin', 'Close')
    expect((await call(api, 'POST', `/api/admin/games/${seat.gameId}/end`, 'admin')).status).toBe(
      200,
    )
    expect((await call(api, 'GET', '/api/realm/village', 'admin', seat.gameId)).status).toBe(200)
    const write = await call(api, 'POST', '/api/realm/village/upgrade', 'admin', seat.gameId, {
      building: 'farm',
    })
    expect(write.status).toBe(409)
    expect((await write.json()).error.code).toBe('GAME_ENDED')
    const join = await call(
      api,
      'POST',
      `/api/games/${seat.gameId}/join`,
      'bob',
      undefined,
      seatInput('Tard'),
    )
    expect(join.status).toBe(409)
  })
})

const hexOfTile = (tileId: string) => hexOf(tileId) ?? { x: -99, y: -99 }
