import type { EventStore, NewEvent } from '@/platform/event-store/event-store'
import type { MarchRepository, NobilityRepository, TileRepository } from '../application/ports'
import { TILE_STREAM_PREFIX, tileStream } from '../contracts'
import { type MarchEvent, replayMarch } from '../domain/march'
import { type NobilityEvent, replayNobility } from '../domain/nobility'
import { replay, type TileEvent } from '../domain/tile'

/** Flux des cartes adoptées par le Territoire, distinct des flux des cases. */
const WORLD_STREAM = 'territory-world'

/** Événements qui changent le propriétaire d'une case. */
const OWNERSHIP = ['TileOccupied', 'TileConquered', 'GarrisonRecalled', 'TileCleared']

/** Adaptateur du port TileRepository fondé sur le journal d'événements : un flux par case. */
export function createEventStoreTileRepository(store: EventStore): TileRepository {
  return {
    async load(tileId) {
      const stored = await store.read(tileStream(tileId))
      const events = stored.map((e) => ({ type: e.type, data: e.data }) as TileEvent)
      return { state: replay(events), version: stored.at(-1)?.version ?? 0 }
    },

    async save(tileId, version, events, messages) {
      // Les événements de la case et les messages aux villages : une seule transaction.
      await store.append(tileStream(tileId), version, events as unknown as NewEvent[], messages)
    },

    async heldTiles() {
      const events = await store.readAll({ streamPrefix: TILE_STREAM_PREFIX, types: OWNERSHIP })
      const held = new Map<string, boolean>()
      for (const e of events) {
        const tileId = e.stream.slice(TILE_STREAM_PREFIX.length)
        held.set(tileId, e.type === 'TileOccupied' || e.type === 'TileConquered')
      }
      return [...held].filter(([, isHeld]) => isHeld).map(([tileId]) => tileId)
    },

    async world() {
      const events = await store.read(WORLD_STREAM)
      const last = events.at(-1)
      const data = (last?.data ?? { world: 0, seed: 0 }) as { world: number; seed: number }
      return { world: data.world, seed: data.seed, version: last?.version ?? 0 }
    },

    async adoptWorld(version, world, at) {
      const event = { type: 'WorldAdopted', data: { ...world, at } }
      await store.append(WORLD_STREAM, version, [event as unknown as NewEvent])
    },
  }
}

/** Flux d'une marche : un par expédition. */
const marchStream = (expeditionId: string) => `march-${expeditionId}`

/** Adaptateur du port MarchRepository fondé sur le journal d'événements. */
export function createEventStoreMarchRepository(store: EventStore): MarchRepository {
  return {
    async load(expeditionId) {
      const stored = await store.read(marchStream(expeditionId))
      const events = stored.map((e) => ({ type: e.type, data: e.data }) as MarchEvent)
      return { state: replayMarch(events), version: stored.at(-1)?.version ?? 0 }
    },
    async save(expeditionId, version, events, messages) {
      await store.append(
        marchStream(expeditionId),
        version,
        events as unknown as NewEvent[],
        messages,
      )
    },
  }
}

/** Flux de la noblesse d'un joueur : ses unifications de territoire. */
export const nobilityStream = (playerId: string) => `nobility-${playerId}`

/** Adaptateur du port NobilityRepository fondé sur le journal d'événements. */
export function createEventStoreNobilityRepository(store: EventStore): NobilityRepository {
  return {
    async load(playerId) {
      const stored = await store.read(nobilityStream(playerId))
      const events = stored.map((e) => ({ type: e.type, data: e.data }) as NobilityEvent)
      return { state: replayNobility(events), version: stored.at(-1)?.version ?? 0 }
    },
    async save(playerId, version, events, messages) {
      await store.append(
        nobilityStream(playerId),
        version,
        events as unknown as NewEvent[],
        messages,
      )
    },
  }
}
