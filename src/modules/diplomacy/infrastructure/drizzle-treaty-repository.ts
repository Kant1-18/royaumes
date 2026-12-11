import { eq, or } from 'drizzle-orm'
import type { Db } from '@/platform/db/client'
import type { TreatyRecord, TreatyRepository } from '../application/diplomacy-service'
import { treaties } from './schema'

const toRecord = (row: typeof treaties.$inferSelect): TreatyRecord => ({
  ...row,
  kind: row.kind as TreatyRecord['kind'],
  status: row.status as TreatyRecord['status'],
  terms: (row.terms as TreatyRecord['terms']) ?? null,
})

/** Adaptateur du port TreatyRepository, fondé sur la table des traités. */
export function createDrizzleTreatyRepository(db: Db): TreatyRepository {
  return {
    async insert(treaty) {
      await db.insert(treaties).values(treaty)
    },
    async get(id) {
      const [row] = await db.select().from(treaties).where(eq(treaties.id, id))
      return row ? toRecord(row) : null
    },
    async update(id, patch) {
      await db.update(treaties).set(patch).where(eq(treaties.id, id))
    },
    async involving(seat) {
      const rows = await db
        .select()
        .from(treaties)
        .where(or(eq(treaties.fromSeat, seat), eq(treaties.toSeat, seat)))
      return rows.map(toRecord)
    },
  }
}
