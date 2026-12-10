import { ARCHIVE_GAME, gameOf, qualify } from '@/modules/games/contracts'
import type { EventStore, NewEvent } from '@/platform/event-store/event-store'
import type { VillageRepository } from '../application/village-repository'
import { VILLAGE_CHANNEL_PREFIX, villageChannel } from '../contracts'
import { evolve, replay, type VillageEvent, type VillageState } from '../domain/village'
import { coordinatesOf } from '../domain/war'
import { type Hex, hexOf } from '../domain/world'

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
    // Un village replacé sans case attend que son joueur rejoigne la partie : il n'occupe
    // aucune case tant qu'il ne l'a pas fait.
    async homes(game) {
      const events = await store.readAll({
        // Les villages de la partie seulement : leur flux porte le siège « partie~compte ».
        streamPrefix:
          game === ARCHIVE_GAME ? VILLAGE_CHANNEL_PREFIX : villageStream(qualify(game, '')),
        types: [
          'VillageFounded',
          'VillageRelocated',
          'VillageJoined',
          'VillageConquered',
          'ColonyFounded',
          'ColonyConquered',
          'ColonyLost',
        ],
      })
      const homes = new Map<string, Hex>()
      // Colonies et bourgs occupent eux aussi leur case : un village ne s'y élève pas.
      const colonies = new Map<string, { playerId: string; hex: Hex }>()
      for (const e of events) {
        const data = e.data as { tileId?: string; site?: string }
        const owner = e.stream.slice(VILLAGE_CHANNEL_PREFIX.length)
        if (gameOf(owner) !== game) continue
        if (e.type === 'ColonyFounded' || e.type === 'ColonyConquered') {
          const hex = data.tileId ? hexOf(data.tileId) : null
          if (hex) colonies.set(data.tileId as string, { playerId: owner, hex })
          continue
        }
        if (e.type === 'ColonyLost') {
          if (colonies.get(data.site ?? '')?.playerId === owner) colonies.delete(data.site ?? '')
          continue
        }
        if (e.type === 'VillageRelocated') {
          for (const [tileId, colony] of colonies) {
            if (colony.playerId === owner) colonies.delete(tileId)
          }
        }
        const playerId = e.stream.slice(VILLAGE_CHANNEL_PREFIX.length)
        const home = (e.data as { home?: Hex }).home
        // Un village conquis quitte sa case, devenue le bourg du vainqueur.
        if (e.type === 'VillageConquered' || (e.type === 'VillageRelocated' && !home)) {
          homes.delete(playerId)
        } else homes.set(playerId, home ?? coordinatesOf(playerId))
      }
      return [...homes.values(), ...[...colonies.values()].map((colony) => colony.hex)]
    },

    async players() {
      const founded = await store.readAll({
        streamPrefix: VILLAGE_CHANNEL_PREFIX,
        types: ['VillageFounded'],
      })
      return [...new Set(founded.map((e) => e.stream.slice(VILLAGE_CHANNEL_PREFIX.length)))]
    },

    // Le flux des cartes contient aussi les votes : la carte courante est la dernière tirée.
    async world() {
      const events = await store.read(WORLD_STREAM)
      const drawn = events.filter((e) => e.type === 'WorldRegenerated').at(-1)
      const data = (drawn?.data ?? { world: 0, seed: 0 }) as { world: number; seed: number }
      return { world: data.world, seed: data.seed, version: events.at(-1)?.version ?? 0 }
    },

    // Votes pour une nouvelle carte : ceux exprimés depuis le dernier tirage.
    async votes() {
      const events = await store.read(WORLD_STREAM)
      const voters = new Set<string>()
      for (const e of events) {
        const { playerId } = e.data as { playerId?: string }
        if (e.type === 'WorldRegenerated') voters.clear()
        else if (e.type === 'ResetVoteCast' && playerId) voters.add(playerId)
        else if (e.type === 'ResetVoteWithdrawn' && playerId) voters.delete(playerId)
      }
      return { voters: [...voters], version: events.at(-1)?.version ?? 0 }
    },

    async saveVote(expectedVersion, playerId, cast, at) {
      const event = { type: cast ? 'ResetVoteCast' : 'ResetVoteWithdrawn', data: { playerId, at } }
      await store.append(WORLD_STREAM, expectedVersion, [event as unknown as NewEvent])
    },

    async saveWorld(expectedVersion, world, at, messages) {
      const event = { type: 'WorldRegenerated', data: { ...world, at } }
      await store.append(WORLD_STREAM, expectedVersion, [event as unknown as NewEvent], messages)
    },
  }
}
