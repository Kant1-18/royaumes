import { bigint, integer, pgSchema, primaryKey, text } from 'drizzle-orm/pg-core'

/** Schéma PostgreSQL du module Succès : il ne contient que des modèles de lecture. */
export const achievements = pgSchema('achievements')

/** Compteurs de chaque joueur, tenus à jour par la projection des succès. */
export const progress = achievements.table(
  'progress',
  {
    playerId: text('player_id').notNull(),
    metric: text('metric').notNull(),
    value: integer('value').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.metric] })],
)

/** Succès débloqués, avec l'instant de l'événement qui les a débloqués. */
export const unlocked = achievements.table(
  'unlocked',
  {
    playerId: text('player_id').notNull(),
    achievementId: text('achievement_id').notNull(),
    unlockedAt: bigint('unlocked_at', { mode: 'number' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.achievementId] })],
)

/**
 * Offres du Marché en cours : le vendeur et l'acheteur, retenus jusqu'à la conclusion de
 * l'échange, dont l'événement ne nomme ni l'un ni l'autre.
 */
export const pendingTrades = achievements.table('pending_trades', {
  offerId: text('offer_id').primaryKey(),
  sellerId: text('seller_id').notNull(),
  buyerId: text('buyer_id'),
})
