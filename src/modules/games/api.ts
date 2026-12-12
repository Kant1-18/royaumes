import { Hono } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import type { AppEnv } from '@/platform/http/types'
import { validateJson } from '@/platform/http/validate'
import type { GameError, GamesService } from './application/games-service'
import { CreateGameInput, GAME_COOKIE, JoinGameInput } from './contracts'

/** Code HTTP de chaque refus. */
const STATUS: Record<GameError, 404 | 409 | 422> = {
  NOT_FOUND: 404,
  CLOSED: 409,
  FULL: 409,
  ALREADY_JOINED: 409,
  ENDED: 409,
  NOT_ENDED: 409,
  INVALID: 422,
}

/**
 * Sous-application du module Parties, montée sur /api/games : le salon (liste, création,
 * adhésion), et le choix de la partie ouverte, retenu par un cookie que lisent les autres
 * modules pour désigner le siège du joueur.
 */
export function createGamesApi(service: GamesService) {
  /** Retient la partie ouverte par le joueur, pour trente jours. */
  const remember = (c: Parameters<typeof setCookie>[0], gameId: string) =>
    setCookie(c, GAME_COOKIE, gameId, {
      path: '/',
      sameSite: 'Lax',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      maxAge: 30 * 24 * 3600,
    })

  return (
    new Hono<AppEnv>()
      .get('/', async (c) => c.json({ games: await service.list(c.var.userId) }))

      // Partie ouverte par le joueur, et son siège ; null s'il n'en a ouvert aucune.
      .get('/current', async (c) => {
        const gameId = getCookie(c, GAME_COOKIE)
        if (!gameId) return c.json({ game: null, seat: null })
        const [game, seat] = await Promise.all([
          service.get(gameId, c.var.userId),
          service.seat(c.var.userId, gameId),
        ])
        return c.json({ game: seat ? game : null, seat })
      })

      .post('/', validateJson(CreateGameInput), async (c) => {
        const result = await service.create(c.var.userId, c.req.valid('json'))
        if (!result.ok) return c.json({ error: result.error }, STATUS[result.error.code])
        remember(c, result.value.gameId)
        return c.json({ seat: result.value }, 201)
      })

      .post('/:id/join', validateJson(JoinGameInput), async (c) => {
        const result = await service.join(c.var.userId, c.req.param('id'), c.req.valid('json'))
        if (!result.ok) return c.json({ error: result.error }, STATUS[result.error.code])
        remember(c, result.value.gameId)
        return c.json({ seat: result.value }, 201)
      })

      // Progression vers les victoires de la partie : réservée à ses seigneurs.
      .get('/:id/progress', async (c) => {
        const id = c.req.param('id')
        if (!(await service.seat(c.var.userId, id))) {
          return c.json({ error: { code: 'NOT_FOUND' as const } }, 404)
        }
        const progress = await service.progress(id)
        if (!progress) return c.json({ error: { code: 'NOT_FOUND' as const } }, 404)
        return c.json({ progress })
      })

      // Ouvre une partie où le joueur a un siège : les pages du jeu la montrent désormais.
      .post('/:id/enter', async (c) => {
        const seat = await service.seat(c.var.userId, c.req.param('id'))
        if (!seat) return c.json({ error: { code: 'NOT_FOUND' as const } }, 404)
        remember(c, seat.gameId)
        return c.json({ seat })
      })
  )
}

export type GamesApi = ReturnType<typeof createGamesApi>
