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
    async map() {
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
      return { position, tiles: rows }
    },
  }
}
