import { asc, desc, like, notLike, sql } from 'drizzle-orm'
import { ARCHIVE_GAME, qualify } from '@/modules/games/contracts'
import type { Db } from '@/platform/db/client'
import type { ProjectionRunner } from '@/platform/projection/projection'
import type { RankingReader } from '../application/ranking-reader'
import { RANKING_WEIGHTS } from '../contracts'
import { rankingProjection } from './ranking-projection'
import { players } from './schema'

/** Score d'un seigneur sur la carte courante, calculé par la base pour le tri. */
const score = sql<number>`(${players.nobility} * ${RANKING_WEIGHTS.nobility} + ${players.colonies} * ${RANKING_WEIGHTS.colonies} + ${players.tiles} * ${RANKING_WEIGHTS.tiles} + ${players.raidsWon} * ${RANKING_WEIGHTS.raidsWon} + ${players.upgrades} * ${RANKING_WEIGHTS.upgrades})::int`

/** Nom affiché d'un joueur : celui de son village. */
const labelOf = (row: typeof players.$inferSelect) => row.village ?? 'Seigneur inconnu'

/** Adaptateur du port RankingReader, fondé sur la table du classement. */
export function createDrizzleRankingReader(db: Db, projections: ProjectionRunner): RankingReader {
  return {
    async top(limit, game = ARCHIVE_GAME) {
      // Rattrapage à la lecture : la table est mise à jour avant d'être lue.
      await projections.catchUp(rankingProjection)

      // La position est lue avant la table : la table reflète au moins cette position.
      // Lue après, elle pourrait annoncer un événement appliqué entre-temps, et absent des lignes.
      const position = await projections.positionOf(rankingProjection.name)
      const rows = await db
        .select({ row: players, score })
        .from(players)
        // Les seigneurs de la partie : leur siège porte son identifiant (nu dans l'archive).
        .where(
          game === ARCHIVE_GAME
            ? notLike(players.playerId, '%~%')
            : like(players.playerId, `${qualify(game, '')}%`),
        )
        .orderBy(desc(score), desc(players.nobility), asc(players.playerId))
        .limit(limit)

      const entries = rows.map(({ row, score }, index) => ({
        rank: index + 1,
        playerId: row.playerId,
        label: labelOf(row),
        score,
        nobility: row.nobility,
        tiles: row.tiles,
        colonies: row.colonies,
        upgrades: row.upgrades,
        raidsWon: row.raidsWon,
      }))
      return { position, entries }
    },
  }
}
