import { eq } from 'drizzle-orm'
import type { Db } from '@/platform/db/client'
import { ERASED_VILLAGE, type PersonalDataContributor } from '@/platform/privacy/privacy'
import { seats } from './infrastructure/schema'

/**
 * Données personnelles du module Parties : les sièges du compte, et le nom de village choisi
 * dans chaque partie. L'effacement remplace ces noms par une mention neutre.
 */
export function createGamesPersonalData(db: Db): PersonalDataContributor {
  return {
    name: 'games',
    async export(userId) {
      const rows = await db.select().from(seats).where(eq(seats.userId, userId))
      return rows.map(({ gameId, villageName, lifestyle, joinedAt }) => ({
        gameId,
        villageName,
        lifestyle,
        joinedAt,
      }))
    },
    async erase(userId) {
      await db.update(seats).set({ villageName: ERASED_VILLAGE }).where(eq(seats.userId, userId))
    },
  }
}
