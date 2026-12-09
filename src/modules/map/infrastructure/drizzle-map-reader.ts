import { asc, desc, eq, lt, sql } from 'drizzle-orm'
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
        // Un village qui n'a pas rejoint la carte courante n'y figure pas.
        .where(eq(villages.placed, true))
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
        colonies: (await db.select().from(colonies)).map((colony) => ({
          ...colony,
          me: colony.playerId === playerId,
        })),
      }
    },

    async villageOwner(tileId) {
      await projections.catchUp(mapProjection)
      // Une colonie occupe sa case comme un village : aucune expédition ne s'y établit.
      const [colony] = await db
        .select({ playerId: colonies.playerId })
        .from(colonies)
        .where(eq(colonies.tileId, tileId))
      if (colony) return colony.playerId
      const rows = await db
        .select({ playerId: villages.playerId, x: villages.x, y: villages.y })
        .from(villages)
        .where(eq(villages.placed, true))
      return rows.find((row) => tileIdOf(homeOf(row)) === tileId)?.playerId ?? null
    },

    async sites() {
      await projections.catchUp(mapProjection)
      const rows = await db
        .select({ playerId: villages.playerId, x: villages.x, y: villages.y })
        .from(villages)
        .where(eq(villages.placed, true))
      const settled = await db
        .select({ tileId: colonies.tileId, playerId: colonies.playerId })
        .from(colonies)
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
