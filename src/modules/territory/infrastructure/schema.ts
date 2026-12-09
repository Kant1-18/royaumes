import { bigint, boolean, integer, pgSchema, text } from 'drizzle-orm/pg-core'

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
