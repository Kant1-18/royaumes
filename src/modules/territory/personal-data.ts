import { eq } from 'drizzle-orm'
import type { Db } from '@/platform/db/client'
import type { StoredEvent } from '@/platform/event-store/event-store'
import { ERASED_VILLAGE, type PersonalDataContributor } from '@/platform/privacy/privacy'
import type { ProjectionRunner } from '@/platform/projection/projection'
import { TILE_STREAM_PREFIX } from './contracts'
import { tiles } from './infrastructure/schema'
import { territoryProjection } from './infrastructure/territory-projection'

/** Champs de nom des événements d'une case, avec le champ de l'identifiant qu'ils nomment. */
const NAME_FIELDS: [id: string, name: string][] = [
  ['playerId', 'playerName'],
  ['previousId', 'previousName'],
  ['ownerId', 'ownerName'],
]

/**
 * Données personnelles du Territoire : le nom du village du joueur, copié dans les événements
 * des cases qu'il a tenues ou attaquées, et dans la carte du territoire.
 */
export function createTerritoryPersonalData(
  db: Db,
  projections: ProjectionRunner,
): PersonalDataContributor {
  return {
    name: 'territory',

    async export(playerId) {
      await projections.catchUp(territoryProjection)
      const held = await db.select().from(tiles).where(eq(tiles.ownerId, playerId))
      return { tiles: held.map(({ tileId, garrison }) => ({ tileId, garrison })) }
    },

    redact(event: StoredEvent, playerId: string) {
      if (!event.stream.startsWith(TILE_STREAM_PREFIX)) return null
      let data: Record<string, unknown> | null = null
      for (const [id, name] of NAME_FIELDS) {
        if (
          event.data[id] === playerId &&
          name in event.data &&
          event.data[name] !== ERASED_VILLAGE
        ) {
          data = { ...(data ?? event.data), [name]: ERASED_VILLAGE }
        }
      }
      return data
    },

    async erase(playerId) {
      await db.update(tiles).set({ ownerName: ERASED_VILLAGE }).where(eq(tiles.ownerId, playerId))
    },
  }
}
