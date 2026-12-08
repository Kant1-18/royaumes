import { eq } from 'drizzle-orm'
import type { Db } from '@/platform/db/client'
import { ERASED_VILLAGE, type PersonalDataContributor } from '@/platform/privacy/privacy'
import type { ProjectionRunner } from '@/platform/projection/projection'
import { mapProjection } from './infrastructure/map-projection'
import { colonies, presence, villages } from './infrastructure/schema'

/**
 * Données personnelles de la Carte : le nom du village et des colonies, copié par la projection, et
 * l'instant du dernier signal de présence. La Carte n'a pas d'événements propres.
 */
export function createMapPersonalData(
  db: Db,
  projections: ProjectionRunner,
): PersonalDataContributor {
  return {
    name: 'map',

    async export(playerId) {
      await projections.catchUp(mapProjection)
      const [village] = await db.select().from(villages).where(eq(villages.playerId, playerId))
      const [seen] = await db.select().from(presence).where(eq(presence.playerId, playerId))
      const owned = await db.select().from(colonies).where(eq(colonies.playerId, playerId))
      return { village: village ?? null, colonies: owned, lastSeen: seen?.lastSeen ?? null }
    },

    // Le village reste sur la carte sous un nom neutre, comme après une reconstruction à
    // partir du journal réécrit ; la présence est supprimée.
    async erase(playerId) {
      await db.update(villages).set({ name: ERASED_VILLAGE }).where(eq(villages.playerId, playerId))
      await db.update(colonies).set({ name: ERASED_VILLAGE }).where(eq(colonies.playerId, playerId))
      await db.delete(presence).where(eq(presence.playerId, playerId))
    },
  }
}
