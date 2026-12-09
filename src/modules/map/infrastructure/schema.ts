import { bigint, boolean, integer, pgSchema, text } from 'drizzle-orm/pg-core'

/**
 * Schéma PostgreSQL du module Carte : un modèle de lecture des villages, dérivé du journal,
 * et la présence des joueurs, qui est sa propre source de vérité.
 */
export const map = pgSchema('map')

/** Villages fondés, tenus à jour par la projection de la carte. */
export const villages = map.table('villages', {
  playerId: text('player_id').primaryKey(),
  name: text('name').notNull(),
  /** Somme des niveaux des bâtiments. */
  levels: integer('levels').notNull().default(0),
  /** Couleur de la bannière et blason du village, choisis par le joueur. */
  banner: text('banner').notNull().default('gold'),
  emblem: text('emblem').notNull().default('castle'),
  /**
   * Case du village, choisie à sa fondation. Nulle pour un village plus ancien, dont la case
   * se déduit de l'identifiant du joueur.
   */
  x: integer('x'),
  y: integer('y'),
  /** Rang de noblesse : nombre de territoires unifiés (1 baron … 6 roi). */
  rank: integer('rank').notNull().default(0),
  /**
   * Faux après une nouvelle carte, tant que le joueur ne l'a pas rejointe : son village n'est
   * alors sur aucune case.
   */
  placed: boolean('placed').notNull().default(true),
})

/** Colonies fondées, tenues à jour par la projection de la carte : une par case. */
export const colonies = map.table('colonies', {
  tileId: text('tile_id').primaryKey(),
  playerId: text('player_id').notNull(),
  name: text('name').notNull(),
  /** Bourg : colonie au territoire unifié, que les autres joueurs peuvent attaquer. */
  borough: boolean('borough').notNull().default(false),
})

/**
 * Joueurs connectés : une ligne par joueur, mise à jour à chaque signal de présence.
 * Aucun historique des connexions n'est conservé.
 */
export const presence = map.table('presence', {
  playerId: text('player_id').primaryKey(),
  lastSeen: bigint('last_seen', { mode: 'number' }).notNull(),
})
