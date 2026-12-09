import { integer, pgSchema, text } from 'drizzle-orm/pg-core'

/** Schéma PostgreSQL du module Classement : il ne contient que des modèles de lecture. */
export const ranking = pgSchema('ranking')

/** Totaux de chaque seigneur, tenus à jour par la projection du classement. */
export const players = ranking.table('players', {
  playerId: text('player_id').primaryKey(),
  /** Nom de son village, connu par l'événement VillageFounded ; null s'il n'en a pas fondé. */
  village: text('village'),
  /** Rang de noblesse : nombre de territoires unifiés (1 baron … 6 roi). */
  nobility: integer('nobility').notNull().default(0),
  /** Nombre d'améliorations de bâtiments du village. */
  upgrades: integer('upgrades').notNull().default(0),
  /** Raids victorieux contre d'autres villages ou bourgs. */
  raidsWon: integer('raids_won').notNull().default(0),
})
