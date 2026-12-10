import { eq, or } from 'drizzle-orm'
import type { Db } from '@/platform/db/client'
import type { PersonalDataContributor } from '@/platform/privacy/privacy'
import { treaties } from './infrastructure/schema'

/**
 * Données personnelles du module Diplomatie : les traités d'un siège. Ils ne portent aucun nom,
 * seulement les sièges ; l'effacement les laisse donc à l'autre seigneur, qui y a part.
 */
export function createDiplomacyPersonalData(db: Db): PersonalDataContributor {
  return {
    name: 'diplomacy',
    async export(seat) {
      const rows = await db
        .select()
        .from(treaties)
        .where(or(eq(treaties.fromSeat, seat), eq(treaties.toSeat, seat)))
      return rows.map(({ kind, status, proposedAt, startedAt, endedAt, perjury }) => ({
        kind,
        status,
        proposedAt,
        startedAt,
        endedAt,
        perjury,
      }))
    },
    async erase() {},
  }
}
