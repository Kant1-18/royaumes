import { like, notLike } from 'drizzle-orm'
import { ARCHIVE_GAME, qualify, unqualify } from '@/modules/games/contracts'
import type { Db } from '@/platform/db/client'
import type { ProjectionRunner } from '@/platform/projection/projection'
import type { TerritoryReader } from '../application/ports'
import type { MarchView } from '../contracts'
import { marchesProjection } from './marches-projection'
import { marches, tiles } from './schema'
import { territoryProjection } from './territory-projection'

/** Adaptateur du port TerritoryReader, fondé sur la table des cases tenues. */
export function createDrizzleTerritoryReader(
  db: Db,
  projections: ProjectionRunner,
): TerritoryReader {
  return {
    async map(game) {
      // Rattrapage à la lecture, puis position lue avant la table, comme pour le Classement.
      await projections.catchUp(territoryProjection)
      const position = await projections.positionOf(territoryProjection.name)
      const rows = await db
        .select({
          tileId: tiles.tileId,
          ownerId: tiles.ownerId,
          ownerName: tiles.ownerName,
          garrison: tiles.garrison,
          unified: tiles.unified,
        })
        .from(tiles)
        // Les cases de la partie seulement, rangées sous « partie~x-y » (nues dans l'archive).
        .where(
          game === ARCHIVE_GAME
            ? notLike(tiles.tileId, '%~%')
            : like(tiles.tileId, `${qualify(game, '')}%`),
        )
      // Armées en route de la partie : leur joueur porte l'identifiant de la partie.
      await projections.catchUp(marchesProjection)
      const moving = await db
        .select()
        .from(marches)
        .where(
          game === ARCHIVE_GAME
            ? notLike(marches.playerId, '%~%')
            : like(marches.playerId, `${qualify(game, '')}%`),
        )
      return {
        position,
        tiles: rows.map((row) => ({ ...row, tileId: unqualify(row.tileId) })),
        marches: moving.map((row) => ({
          ...row,
          path: row.path as string[],
          detail: (row.detail ?? null) as Record<string, number> | null,
          status: row.status as MarchView['status'],
        })),
      }
    },
  }
}
