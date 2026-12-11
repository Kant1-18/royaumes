import { bigint, boolean, integer, jsonb, pgSchema, text } from 'drizzle-orm/pg-core'

/** Schéma PostgreSQL du module Territoire : un modèle de lecture, dérivé du journal. */
export const territory = pgSchema('territory')

/** Cases tenues par un joueur, tenues à jour par la projection du territoire. */
export const tiles = territory.table('tiles', {
  tileId: text('tile_id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  ownerName: text('owner_name').notNull(),
  /** Nombre d'unités de la garnison. */
  garrison: integer('garrison').notNull().default(0),
  /** Case unifiée : acquise pour de bon par son joueur, sans garnison. */
  unified: boolean('unified').notNull().default(false),
  updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
})

/** Marches en cours, visibles de tous les joueurs de leur partie : une ligne par marche. */
export const marches = territory.table('marches', {
  expeditionId: text('expedition_id').primaryKey(),
  playerId: text('player_id').notNull(),
  playerName: text('player_name').notNull(),
  /** Cases du chemin (identifiants nus), la case visée en dernier. */
  path: jsonb('path').notNull(),
  stepMs: integer('step_ms').notNull(),
  startedAt: bigint('started_at', { mode: 'number' }).notNull(),
  /** Dernière case atteinte ; -1 avant le premier pas. */
  index: integer('index').notNull().default(-1),
  /** marching, halted ou recalled ; la marche finie est retirée. */
  status: text('status').notNull(),
  units: integer('units').notNull(),
  /** Composition de l'armée : montrée à son seigneur, et aux espions (Intrigue). */
  detail: jsonb('detail'),
  /** Rappel : instant du retour au point de départ. */
  returnsAt: bigint('returns_at', { mode: 'number' }),
  /** Raid contre un village, ou colon en route. */
  raid: boolean('raid').notNull().default(false),
  settle: boolean('settle').notNull().default(false),
})
