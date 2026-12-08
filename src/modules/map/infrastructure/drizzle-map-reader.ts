import { asc, desc, eq, lt, sql } from 'drizzle-orm'
import { coordinatesOf } from '@/modules/realm/contracts'
import type { Db } from '@/platform/db/client'
import type { ProjectionRunner } from '@/platform/projection/projection'
import type { MapReader } from '../application/map-reader'
import { mapProjection } from './map-projection'
import { presence, villages } from './schema'

/**
 * Nombre maximal de villages présentés sur la carte : les joueurs connectés d'abord, puis
 * les autres par ordre alphabétique. Le village du joueur est toujours présenté.
 */
const MAP_LIMIT = 300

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
          lastSeen: presence.lastSeen,
        })
        .from(villages)
        .leftJoin(presence, eq(presence.playerId, villages.playerId))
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
          ...coordinatesOf(row.playerId),
          levels: row.levels,
          online: row.lastSeen !== null && row.lastSeen >= since,
          me: row.playerId === playerId,
        })),
      }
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
