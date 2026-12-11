import { eq } from 'drizzle-orm'
import type { Db } from '@/platform/db/client'
import type {
  ClaimRecord,
  CourtRepository,
  DemandRecord,
  WarRecord,
} from '../application/court-service'
import { claims, demands, wars } from './schema'

/** Adaptateur du port CourtRepository : revendications, guerres et tributs exigés. */
export function createDrizzleCourtRepository(db: Db): CourtRepository {
  return {
    async claims(game) {
      return (await db.select().from(claims).where(eq(claims.gameId, game))) as ClaimRecord[]
    },
    async insertClaim(claim) {
      await db.insert(claims).values(claim)
    },
    async updateClaim(id, patch) {
      await db.update(claims).set(patch).where(eq(claims.id, id))
    },
    async wars(game) {
      return (await db.select().from(wars).where(eq(wars.gameId, game))) as WarRecord[]
    },
    async insertWar(war) {
      await db.insert(wars).values(war)
    },
    async updateWar(id, patch) {
      await db.update(wars).set(patch).where(eq(wars.id, id))
    },
    async demands(game) {
      return (await db.select().from(demands).where(eq(demands.gameId, game))) as DemandRecord[]
    },
    async insertDemand(demand) {
      await db.insert(demands).values(demand)
    },
    async updateDemand(id, patch) {
      await db.update(demands).set(patch).where(eq(demands.id, id))
    },
  }
}
