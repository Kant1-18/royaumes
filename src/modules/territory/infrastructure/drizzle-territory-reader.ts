import { like, notLike } from 'drizzle-orm'
import { ARCHIVE_GAME, qualify, unqualify } from '@/modules/games/contracts'
import type { Db } from '@/platform/db/client'
import type { ProjectionRunner } from '@/platform/projection/projection'
import type { TerritoryReader } from '../application/ports'
import { tiles } from './schema'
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
      return {
        position,
        tiles: rows.map((row) => ({ ...row, tileId: unqualify(row.tileId) })),
      }
    },
  }
}
