import { asc, eq } from 'drizzle-orm'
import type { Db } from '@/platform/db/client'
import type { GameRecord, GamesRepository, SeatRecord } from '../application/games-service'
import { gamesTable, seats } from './schema'

const toGame = (row: typeof gamesTable.$inferSelect): GameRecord => ({
  ...row,
  victories: row.victories as GameRecord['victories'],
  outcome: (row.outcome ?? null) as GameRecord['outcome'],
  claims: (row.claims ?? {}) as NonNullable<GameRecord['claims']>,
})

const toSeat = (row: typeof seats.$inferSelect): SeatRecord => ({
  ...row,
  lifestyle: row.lifestyle as SeatRecord['lifestyle'],
})

/** Adaptateur du port GamesRepository, fondé sur les tables du schéma games. */
export function createDrizzleGamesRepository(db: Db): GamesRepository {
  return {
    async create(game) {
      await db.insert(gamesTable).values(game)
    },
    async get(gameId) {
      const [row] = await db.select().from(gamesTable).where(eq(gamesTable.id, gameId))
      return row ? toGame(row) : null
    },
    async list() {
      return (await db.select().from(gamesTable)).map(toGame)
    },
    async seats(gameId) {
      const rows = await db
        .select()
        .from(seats)
        .where(eq(seats.gameId, gameId))
        .orderBy(asc(seats.joinedAt))
      return rows.map(toSeat)
    },
    async seatsOf(userId) {
      return (await db.select().from(seats).where(eq(seats.userId, userId))).map(toSeat)
    },
    async addSeat(seat) {
      const added = await db
        .insert(seats)
        .values(seat)
        .onConflictDoNothing()
        .returning({ seatId: seats.seatId })
      return added.length > 0
    },
    async setClaims(gameId, claims) {
      await db.update(gamesTable).set({ claims }).where(eq(gamesTable.id, gameId))
    },
    async update(gameId, patch) {
      await db.update(gamesTable).set(patch).where(eq(gamesTable.id, gameId))
    },
    async remove(gameId) {
      await db.delete(seats).where(eq(seats.gameId, gameId))
      await db.delete(gamesTable).where(eq(gamesTable.id, gameId))
    },
    async end(gameId, at, outcome) {
      await db.update(gamesTable).set({ endedAt: at, outcome }).where(eq(gamesTable.id, gameId))
    },
  }
}
