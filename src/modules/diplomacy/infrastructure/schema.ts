import { bigint, boolean, index, pgSchema, text } from 'drizzle-orm/pg-core'

/** Schéma PostgreSQL du module Diplomatie : les traités entre seigneurs. */
export const diplomacy = pgSchema('diplomacy')

/** Traités : proposés, en vigueur, ou terminés (refusés, annulés, rompus). */
export const treaties = diplomacy.table(
  'treaties',
  {
    id: text('id').primaryKey(),
    gameId: text('game_id').notNull(),
    kind: text('kind').notNull(),
    /** Sièges du proposant et du destinataire. */
    fromSeat: text('from_seat').notNull(),
    toSeat: text('to_seat').notNull(),
    status: text('status').notNull(),
    proposedAt: bigint('proposed_at', { mode: 'number' }).notNull(),
    startedAt: bigint('started_at', { mode: 'number' }),
    endedAt: bigint('ended_at', { mode: 'number' }),
    brokenBy: text('broken_by'),
    perjury: boolean('perjury').notNull().default(false),
    lastTributeAt: bigint('last_tribute_at', { mode: 'number' }),
  },
  (t) => [index('treaties_from_idx').on(t.fromSeat), index('treaties_to_idx').on(t.toSeat)],
)
