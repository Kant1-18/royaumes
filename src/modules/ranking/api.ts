import { Hono } from 'hono'
import { gameOf } from '@/modules/games/contracts'
import type { AppEnv } from '@/platform/http/types'
import type { RankingReader } from './application/ranking-reader'
import { RANKING_SIZE } from './contracts'

/**
 * Sous-application Hono du module Classement, montée sur /api/ranking.
 * Elle ne comporte qu'une route de lecture : le module n'accepte aucune commande.
 */
export function createRankingApi(reader: RankingReader) {
  // Le classement de la partie du joueur.
  return new Hono<AppEnv>().get('/players', async (c) =>
    c.json(await reader.top(RANKING_SIZE, gameOf(c.var.userId))),
  )
}

/** Type de la sous-application, utilisé par le client typé de l'interface. */
export type RankingApi = ReturnType<typeof createRankingApi>
