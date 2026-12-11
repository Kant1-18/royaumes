import { eq, or } from 'drizzle-orm'
import type { Db } from '@/platform/db/client'
import type { PersonalDataContributor } from '@/platform/privacy/privacy'
import { claims, demands, treaties, wars } from './infrastructure/schema'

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
      const pacts = rows.map(({ kind, status, proposedAt, startedAt, endedAt, perjury }) => ({
        kind,
        status,
        proposedAt,
        startedAt,
        endedAt,
        perjury,
      }))
      // Règles féodales : revendications, guerres et tributs exigés du siège.
      const forged = await db.select().from(claims).where(eq(claims.seat, seat))
      const fought = await db
        .select()
        .from(wars)
        .where(or(eq(wars.attacker, seat), eq(wars.defender, seat)))
      const demanded = await db
        .select()
        .from(demands)
        .where(or(eq(demands.fromSeat, seat), eq(demands.toSeat, seat)))
      if (forged.length === 0 && fought.length === 0 && demanded.length === 0) return pacts
      return {
        treaties: pacts,
        claims: forged.map(({ siteName, readyAt, used }) => ({ siteName, readyAt, used })),
        wars: fought.map(({ goal, startedAt, endedAt, outcome }) => ({
          goal,
          startedAt,
          endedAt,
          outcome,
        })),
        demands: demanded.map(({ at, status }) => ({ at, status })),
      }
    },
    async erase() {},
  }
}
