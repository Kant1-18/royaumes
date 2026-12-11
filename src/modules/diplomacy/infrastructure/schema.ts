import { bigint, boolean, index, integer, jsonb, pgSchema, text } from 'drizzle-orm/pg-core'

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
    /** Vassalité : les clauses du contrat. */
    terms: jsonb('terms').$type<{ tribute: number; ost: boolean; protection: boolean }>(),
  },
  (t) => [index('treaties_from_idx').on(t.fromSeat), index('treaties_to_idx').on(t.toSeat)],
)

/** Revendications sur la ville d'un autre seigneur : forgées, prêtes, ou employées. */
export const claims = diplomacy.table(
  'claims',
  {
    id: text('id').primaryKey(),
    gameId: text('game_id').notNull(),
    seat: text('seat').notNull(),
    target: text('target').notNull(),
    site: text('site').notNull(),
    siteName: text('site_name').notNull(),
    readyAt: bigint('ready_at', { mode: 'number' }).notNull(),
    used: boolean('used').notNull().default(false),
  },
  (t) => [index('claims_seat_idx').on(t.seat), index('claims_target_idx').on(t.target)],
)

/** Guerres déclarées : leurs deux camps, leur but, leur score et leur issue. */
export const wars = diplomacy.table(
  'wars',
  {
    id: text('id').primaryKey(),
    gameId: text('game_id').notNull(),
    goal: text('goal').notNull(),
    attacker: text('attacker').notNull(),
    defender: text('defender').notNull(),
    attackers: jsonb('attackers').$type<string[]>().notNull(),
    defenders: jsonb('defenders').$type<string[]>().notNull(),
    site: text('site'),
    siteName: text('site_name'),
    claimId: text('claim_id'),
    treatyId: text('treaty_id'),
    score: integer('score').notNull().default(0),
    battles: jsonb('battles').$type<string[]>().notNull(),
    peaceOffer: text('peace_offer'),
    startedAt: bigint('started_at', { mode: 'number' }).notNull(),
    endedAt: bigint('ended_at', { mode: 'number' }),
    outcome: text('outcome'),
  },
  (t) => [index('wars_game_idx').on(t.gameId)],
)

/** Tributs exigés par un comte à un seigneur plus faible. */
export const demands = diplomacy.table(
  'demands',
  {
    id: text('id').primaryKey(),
    gameId: text('game_id').notNull(),
    fromSeat: text('from_seat').notNull(),
    toSeat: text('to_seat').notNull(),
    at: bigint('at', { mode: 'number' }).notNull(),
    expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
    status: text('status').notNull(),
  },
  (t) => [index('demands_from_idx').on(t.fromSeat), index('demands_to_idx').on(t.toSeat)],
)
