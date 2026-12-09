import type { EventStore, NewEvent } from '@/platform/event-store/event-store'
import type { VillageRepository } from '../application/village-repository'
import { VILLAGE_CHANNEL_PREFIX, villageChannel } from '../contracts'
import { replay, type VillageEvent } from '../domain/village'
import { coordinatesOf } from '../domain/war'
import type { Hex } from '../domain/world'

/** Nom du flux qui contient les événements du village d'un joueur : celui de son canal. */
const villageStream = villageChannel

/**
 * Adaptateur du port VillageRepository fondé sur le journal d'événements.
 * Il traduit entre les événements typés du domaine et les événements génériques
 * de la plateforme, qui n'en connaît ni les types ni la structure.
 */
export function createEventStoreVillageRepository(store: EventStore): VillageRepository {
  return {
    async load(userId) {
      const stored = await store.read(villageStream(userId))
      // Les événements relus sont reconvertis en événements du domaine, puis rejoués.
      const events = stored.map((e) => ({ type: e.type, data: e.data }) as VillageEvent)
      return { state: replay(events), version: stored.at(-1)?.version ?? 0 }
    },

    async save(userId, expectedVersion, events, messages) {
      // Les événements du domaine sont transmis au journal sous leur forme générique,
      // avec les messages éventuels, enregistrés dans la même transaction.
      await store.append(
        villageStream(userId),
        expectedVersion,
        events as unknown as NewEvent[],
        messages,
      )
    },

    // Un village fondé avant l'enregistrement de sa case occupe celle de son identifiant.
    async homes() {
      const founded = await store.readAll({
        streamPrefix: VILLAGE_CHANNEL_PREFIX,
        types: ['VillageFounded'],
      })
      return founded.map(
        (e) =>
          (e.data as { home?: Hex }).home ??
          coordinatesOf(e.stream.slice(VILLAGE_CHANNEL_PREFIX.length)),
      )
    },
  }
}
