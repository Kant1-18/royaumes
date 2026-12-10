import { eq, sql } from 'drizzle-orm'
import type { Projection } from '@/platform/projection/projection'
import { TILE_STREAM_PREFIX } from '../contracts'
import { headcount, type TileEvent } from '../domain/tile'
import { tiles } from './schema'

/** Événements des cases qui changent la carte du territoire. */
const TYPES: TileEvent['type'][] = [
  'TileOccupied',
  'TileConquered',
  'AssaultRepelled',
  'GarrisonRecalled',
  'TileCleared',
  'TileRaided',
  'TileUnified',
  'TileTransferred',
]

/** Projection du territoire : une ligne par case tenue, avec son propriétaire et sa garnison. */
export const territoryProjection: Projection = {
  name: 'territory',
  version: 1,
  eventTypes: TYPES,

  async apply(stored, tx) {
    if (!stored.stream.startsWith(TILE_STREAM_PREFIX)) return
    const tileId = stored.stream.slice(TILE_STREAM_PREFIX.length)
    const event = { type: stored.type, data: stored.data } as unknown as TileEvent
    switch (event.type) {
      case 'TileOccupied': {
        const { data } = event
        const added = headcount(data.units)
        await tx
          .insert(tiles)
          .values({
            tileId,
            ownerId: data.playerId,
            ownerName: data.playerName,
            garrison: added,
            updatedAt: data.at,
          })
          .onConflictDoUpdate({
            target: tiles.tileId,
            set: { garrison: sql`${tiles.garrison} + ${added}`, updatedAt: data.at },
          })
        return
      }
      case 'TileConquered': {
        const { data } = event
        const row = {
          ownerId: data.playerId,
          ownerName: data.playerName,
          garrison: headcount(data.garrison),
          updatedAt: data.at,
        }
        await tx
          .insert(tiles)
          .values({ tileId, ...row })
          .onConflictDoUpdate({ target: tiles.tileId, set: row })
        return
      }
      case 'AssaultRepelled': {
        const lost = headcount(event.data.defenderLosses)
        await tx
          .update(tiles)
          .set({
            garrison: sql`greatest(0, ${tiles.garrison} - ${lost})`,
            updatedAt: event.data.at,
          })
          .where(eq(tiles.tileId, tileId))
        return
      }
      case 'TileTransferred': {
        const { data } = event
        const row = {
          ownerId: data.to,
          ownerName: data.toName,
          garrison: 0,
          unified: true,
          updatedAt: data.at,
        }
        await tx
          .insert(tiles)
          .values({ tileId, ...row })
          .onConflictDoUpdate({ target: tiles.tileId, set: row })
        return
      }
      case 'TileUnified': {
        const { data } = event
        // Case sans maître revendiquée à l'unification : elle entre dans la table.
        if (data.claimedAs) {
          const row = {
            ownerId: data.playerId,
            ownerName: data.claimedAs,
            garrison: 0,
            unified: true,
            updatedAt: data.at,
          }
          await tx
            .insert(tiles)
            .values({ tileId, ...row })
            .onConflictDoUpdate({ target: tiles.tileId, set: row })
          return
        }
        await tx.update(tiles).set({ garrison: 0, unified: true }).where(eq(tiles.tileId, tileId))
        return
      }
      case 'GarrisonRecalled':
      case 'TileCleared':
      case 'TileRaided':
        await tx.delete(tiles).where(eq(tiles.tileId, tileId))
        return
    }
  },

  async reset(tx) {
    await tx.delete(tiles)
  },
}
