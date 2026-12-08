import { eq } from 'drizzle-orm'
import type { Db } from '@/platform/db/client'
import type { ProjectionRunner } from '@/platform/projection/projection'
import type { AchievementsReader } from '../application/achievements-reader'
import { ACHIEVEMENTS } from '../domain/catalog'
import { achievementsProjection } from './achievements-projection'
import { progress, unlocked } from './schema'

/** Adaptateur du port AchievementsReader, fondé sur les tables du schéma achievements. */
export function createDrizzleAchievementsReader(
  db: Db,
  projections: ProjectionRunner,
): AchievementsReader {
  return {
    async of(playerId) {
      // Rattrapage à la lecture, puis position lue avant les tables, comme pour le Classement.
      await projections.catchUp(achievementsProjection)
      const position = await projections.positionOf(achievementsProjection.name)
      const counters = await db.select().from(progress).where(eq(progress.playerId, playerId))
      const unlocks = await db.select().from(unlocked).where(eq(unlocked.playerId, playerId))
      const value = new Map(counters.map((row) => [row.metric, row.value]))
      const when = new Map(unlocks.map((row) => [row.achievementId, row.unlockedAt]))
      return {
        position,
        achievements: ACHIEVEMENTS.map(({ metric, ...achievement }) => ({
          ...achievement,
          progress: Math.min(achievement.threshold, value.get(metric) ?? 0),
          unlockedAt: when.get(achievement.id) ?? null,
        })),
      }
    },
  }
}
