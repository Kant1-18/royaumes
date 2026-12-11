import { eq } from 'drizzle-orm'
import type { Projection } from '@/platform/projection/projection'
import type { MarchEvent } from '../domain/march'
import { headcount } from '../domain/tile'
import { marches } from './schema'

/** Préfixe des flux des marches : un par expédition. */
export const MARCH_STREAM_PREFIX = 'march-'

/** Événements des marches. */
export const MARCH_EVENT_TYPES: MarchEvent['type'][] = [
  'MarchStarted',
  'MarchAdvanced',
  'MarchHalted',
  'MarchFought',
  'MarchRecalled',
  'MarchEnded',
]

/**
 * Projection des marches : les armées en route de chaque partie, que tous ses joueurs voient
 * avancer sur la carte. Une marche finie disparaît.
 */
export const marchesProjection: Projection = {
  name: 'territory-marches',
  // Version 2 : la composition des armées, pour leur seigneur et les espions.
  version: 2,
  eventTypes: MARCH_EVENT_TYPES,

  async apply(stored, tx) {
    if (!stored.stream.startsWith(MARCH_STREAM_PREFIX)) return
    const expeditionId = stored.stream.slice(MARCH_STREAM_PREFIX.length)
    const event = { type: stored.type, data: stored.data } as unknown as MarchEvent
    const where = eq(marches.expeditionId, expeditionId)
    switch (event.type) {
      case 'MarchStarted': {
        const { data } = event
        const row = {
          playerId: data.playerId,
          playerName: data.playerName,
          path: data.path,
          stepMs: data.stepMs,
          startedAt: data.startedAt,
          index: -1,
          status: 'marching',
          units: headcount(data.units),
          detail: data.units,
          returnsAt: null,
          raid: data.raid !== undefined,
          settle: data.settle !== undefined,
        }
        await tx
          .insert(marches)
          .values({ expeditionId, ...row })
          .onConflictDoUpdate({ target: marches.expeditionId, set: row })
        return
      }
      case 'MarchAdvanced':
        await tx.update(marches).set({ index: event.data.index }).where(where)
        return
      case 'MarchHalted':
        await tx.update(marches).set({ index: event.data.index, status: 'halted' }).where(where)
        return
      case 'MarchFought':
        await tx
          .update(marches)
          .set({
            index: event.data.index,
            units: headcount(event.data.units),
            detail: event.data.units,
          })
          .where(where)
        return
      case 'MarchRecalled':
        await tx
          .update(marches)
          .set({ index: event.data.index, status: 'recalled', returnsAt: event.data.returnsAt })
          .where(where)
        return
      case 'MarchEnded':
        await tx.delete(marches).where(where)
        return
    }
  },

  async reset(tx) {
    await tx.delete(marches)
  },
}
