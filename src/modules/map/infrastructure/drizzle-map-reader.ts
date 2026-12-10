import { and, asc, desc, eq, like, lt, notLike, sql } from 'drizzle-orm'
import { ARCHIVE_GAME, gameOf, qualify, unqualify } from '@/modules/games/contracts'
import {
  BANNER_COLORS,
  type BannerColor,
  coordinatesOf,
  EMBLEMS,
  type Emblem,
  tileIdOf,
} from '@/modules/realm/contracts'
import type { Db } from '@/platform/db/client'
import type { ProjectionRunner } from '@/platform/projection/projection'
import type { MapReader } from '../application/map-reader'
import { mapProjection } from './map-projection'
import { colonies, presence, villages } from './schema'

/**
 * Nombre maximal de villages présentés sur la carte : les joueurs connectés d'abord, puis
 * les autres par ordre alphabétique. Le village du joueur est toujours présenté.
 */
const MAP_LIMIT = 300

/** Case d'un village : celle enregistrée à sa fondation, ou celle de l'identifiant du joueur. */
const homeOf = (row: { playerId: string; x: number | null; y: number | null }) =>
  row.x !== null && row.y !== null ? { x: row.x, y: row.y } : coordinatesOf(row.playerId)

/**
 * Lignes d'une partie : leur clé (siège ou case) est qualifiée par la partie, et nue dans
 * l'archive.
 */
const ofGame = (column: Parameters<typeof like>[0], game: string) =>
  game === ARCHIVE_GAME ? notLike(column, '%~%') : like(column, `${qualify(game, '')}%`)

/** Adaptateur du port MapReader, fondé sur les tables du schéma map. */
export function createDrizzleMapReader(db: Db, projections: ProjectionRunner): MapReader {
  return {
    async map(playerId, since) {
      // Rattrapage à la lecture : la table des villages est mise à jour avant d'être lue.
      await projections.catchUp(mapProjection)
      const rows = await db
        .select({
          playerId: villages.playerId,
          name: villages.name,
          levels: villages.levels,
          banner: villages.banner,
          emblem: villages.emblem,
          x: villages.x,
          y: villages.y,
          rank: villages.rank,
          lastSeen: presence.lastSeen,
        })
        .from(villages)
        .leftJoin(presence, eq(presence.playerId, villages.playerId))
        // Les villages de la partie du joueur ; un village qui n'a pas rejoint la carte n'y
        // figure pas.
        .where(and(eq(villages.placed, true), ofGame(villages.playerId, gameOf(playerId))))
        .orderBy(
          desc(sql`${villages.playerId} = ${playerId}`),
          sql`${presence.lastSeen} desc nulls last`,
          asc(villages.name),
        )
        .limit(MAP_LIMIT)
      return {
        villages: rows.map((row) => ({
          playerId: row.playerId,
          name: row.name,
          ...homeOf(row),
          levels: row.levels,
          // Une valeur inconnue du catalogue reprend l'apparence par défaut.
          banner: (row.banner in BANNER_COLORS ? row.banner : 'gold') as BannerColor,
          emblem: (row.emblem in EMBLEMS ? row.emblem : 'castle') as Emblem,
          online: row.lastSeen !== null && row.lastSeen >= since,
          me: row.playerId === playerId,
          rank: row.rank,
        })),
        colonies: (
          await db
            .select()
            .from(colonies)
            .where(ofGame(colonies.tileId, gameOf(playerId)))
        ).map((colony) => ({
          ...colony,
          tileId: unqualify(colony.tileId),
          me: colony.playerId === playerId,
        })),
      }
    },

    async villageOwner(game, tileId) {
      await projections.catchUp(mapProjection)
      // Une colonie occupe sa case comme un village : aucune expédition ne s'y établit.
      const [colony] = await db
        .select({ playerId: colonies.playerId })
        .from(colonies)
        .where(eq(colonies.tileId, qualify(game, tileId)))
      if (colony) return colony.playerId
      const rows = await db
        .select({ playerId: villages.playerId, x: villages.x, y: villages.y })
        .from(villages)
        .where(and(eq(villages.placed, true), ofGame(villages.playerId, game)))
      return rows.find((row) => tileIdOf(homeOf(row)) === tileId)?.playerId ?? null
    },

    async sites(game) {
      await projections.catchUp(mapProjection)
      const rows = await db
        .select({ playerId: villages.playerId, x: villages.x, y: villages.y })
        .from(villages)
        .where(and(eq(villages.placed, true), ofGame(villages.playerId, game)))
      const settled = (
        await db
          .select({ tileId: colonies.tileId, playerId: colonies.playerId })
          .from(colonies)
          .where(ofGame(colonies.tileId, game))
      ).map((colony) => ({ ...colony, tileId: unqualify(colony.tileId) }))
      return [
        ...rows.map((row) => ({
          tileId: tileIdOf(homeOf(row)),
          playerId: row.playerId,
          kind: 'village' as const,
        })),
        ...settled.map((colony) => ({ ...colony, kind: 'colony' as const })),
      ]
    },

    async touch(playerId, at) {
      await db
        .insert(presence)
        .values({ playerId, lastSeen: at })
        .onConflictDoUpdate({ target: presence.playerId, set: { lastSeen: at } })
    },

    async removeStale(before) {
      const removed = await db
        .delete(presence)
        .where(lt(presence.lastSeen, before))
        .returning({ id: presence.playerId })
      return removed.length
    },
  }
}
