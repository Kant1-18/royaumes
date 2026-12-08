import type { EventStore, NewEvent } from '@/platform/event-store/event-store'
import type { TileRepository } from '../application/ports'
import { tileStream } from '../contracts'
import { replay, type TileEvent } from '../domain/tile'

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
  }
}
