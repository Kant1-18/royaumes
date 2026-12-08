import { eq } from 'drizzle-orm'
import type { Db } from '@/platform/db/client'
import type { PersonalDataContributor } from '@/platform/privacy/privacy'
import type { AchievementsReader } from './application/achievements-reader'
import { progress, unlocked } from './infrastructure/schema'

/**
 * Données des Succès : les compteurs et les succès d'un joueur, désigné par son identifiant.
 * Le module n'a pas d'événements propres, et ne copie aucun nom.
 */
export function createAchievementsPersonalData(
  db: Db,
  reader: AchievementsReader,
): PersonalDataContributor {
  return {
    name: 'achievements',

    async export(playerId) {
      const { achievements } = await reader.of(playerId)
      return achievements.filter((achievement) => achievement.unlockedAt !== null)
    },

    async erase(playerId) {
      await db.delete(unlocked).where(eq(unlocked.playerId, playerId))
      await db.delete(progress).where(eq(progress.playerId, playerId))
    },
  }
}
