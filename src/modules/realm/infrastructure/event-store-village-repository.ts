import type { EventStore, NewEvent } from '@/platform/event-store/event-store'
import type { VillageRepository } from '../application/village-repository'
import { VILLAGE_CHANNEL_PREFIX, villageChannel } from '../contracts'
import { evolve, replay, type VillageEvent, type VillageState } from '../domain/village'
import { coordinatesOf } from '../domain/war'
import type { Hex } from '../domain/world'

/** Nom du flux qui contient les événements du village d'un joueur : celui de son canal. */
const villageStream = villageChannel

/** Flux des cartes successives du royaume. */
const WORLD_STREAM = 'world'

/** Nombre maximal d'états de village gardés en mémoire ; les plus anciens sont oubliés. */
const CACHE_SIZE = 2_000

/**
 * Adaptateur du port VillageRepository fondé sur le journal d'événements.
 * Il traduit entre les événements typés du domaine et les événements génériques
 * de la plateforme, qui n'en connaît ni les types ni la structure.
 *
 * Le dernier état connu de chaque village est gardé en mémoire, avec sa version : un
 * chargement ne relit que les événements enregistrés depuis, au lieu de tout le flux. Les
 * états sont immuables (evolve en produit de nouveaux), et le journal, qui n'accepte un
 * événement qu'à la version attendue, reste la source de vérité.
 */
export function createEventStoreVillageRepository(store: EventStore): VillageRepository {
  const cache = new Map<string, { state: VillageState; version: number }>()
  return {
    async load(userId) {
      const known = cache.get(userId)
      const stored = await store.read(villageStream(userId), known?.version ?? 0)
      // Les événements relus sont reconvertis en événements du domaine, puis rejoués à la
      // suite de l'état connu.
      const events = stored.map((e) => ({ type: e.type, data: e.data }) as VillageEvent)
      const loaded = {
        state: known ? events.reduce(evolve, known.state) : replay(events),
        version: stored.at(-1)?.version ?? known?.version ?? 0,
      }
      // Le village relu passe en tête : les moins consultés sont oubliés les premiers.
      cache.delete(userId)
      cache.set(userId, loaded)
      if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string)
      return loaded
    },

    forget() {
      cache.clear()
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

    // La case d'un village est la dernière enregistrée : à sa fondation, ou lors d'une nouvelle
    // carte. Un village fondé avant l'enregistrement des cases occupe celle de son identifiant.
    async homes() {
      const events = await store.readAll({
        streamPrefix: VILLAGE_CHANNEL_PREFIX,
        types: ['VillageFounded', 'VillageRelocated'],
      })
      const homes = new Map<string, Hex>()
      for (const e of events) {
        const playerId = e.stream.slice(VILLAGE_CHANNEL_PREFIX.length)
        homes.set(playerId, (e.data as { home?: Hex }).home ?? coordinatesOf(playerId))
      }
      return [...homes.values()]
    },

    async players() {
      const founded = await store.readAll({
        streamPrefix: VILLAGE_CHANNEL_PREFIX,
        types: ['VillageFounded'],
      })
      return [...new Set(founded.map((e) => e.stream.slice(VILLAGE_CHANNEL_PREFIX.length)))]
    },

    async world() {
      const events = await store.read(WORLD_STREAM)
      const last = events.at(-1)
      const data = (last?.data ?? { world: 0, seed: 0 }) as { world: number; seed: number }
      return { world: data.world, seed: data.seed, version: last?.version ?? 0 }
    },

    async saveWorld(expectedVersion, world, at, messages) {
      const event = { type: 'WorldRegenerated', data: { ...world, at } }
      await store.append(WORLD_STREAM, expectedVersion, [event as unknown as NewEvent], messages)
    },
  }
}
