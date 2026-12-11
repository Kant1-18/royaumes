import { bigint, boolean, integer, jsonb, pgSchema, primaryKey, text } from 'drizzle-orm/pg-core'

/** Schéma PostgreSQL du module Parties : les parties et les sièges de leurs joueurs. */
export const games = pgSchema('games')

/** Parties : leur carte, leurs réglages, et leur issue une fois terminées. */
export const gamesTable = games.table('games', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** Graine de la carte de continents. */
  seed: integer('seed').notNull(),
  maxPlayers: integer('max_players').notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  /** Fin prévue : la partie s'arrête à cet instant, si aucune victoire n'est atteinte avant. */
  endsAt: bigint('ends_at', { mode: 'number' }).notNull(),
  victories: jsonb('victories').notNull(),
  /** Fin effective, et son issue ; nulles tant que la partie dure. */
  endedAt: bigint('ended_at', { mode: 'number' }),
  outcome: jsonb('outcome'),
  /** Conditions de victoire qui doivent durer (Empire, Hégémonie) : depuis quand. */
  claims: jsonb('claims').notNull().default({}),
  /** Règles des ères (à la Civilization) : les parties créées depuis leur arrivée. */
  civ: boolean('civ').notNull().default(false),
})

/** Sièges : un par joueur et par partie, avec son village et son mode de vie. */
export const seats = games.table(
  'seats',
  {
    gameId: text('game_id').notNull(),
    userId: text('user_id').notNull(),
    seatId: text('seat_id').notNull().unique(),
    villageName: text('village_name').notNull(),
    lifestyle: text('lifestyle'),
    joinedAt: bigint('joined_at', { mode: 'number' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.gameId, t.userId] })],
)
