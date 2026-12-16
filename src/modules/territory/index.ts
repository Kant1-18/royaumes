/**
 * Entrée publique « serveur » du module Territoire.
 * Avec contracts.ts et ui.tsx, c'est le seul fichier du module qui peut être
 * importé depuis l'extérieur.
 */
import type { Db } from '@/platform/db/client'
import type { EventStore } from '@/platform/event-store/event-store'
import type { ProjectionRunner } from '@/platform/projection/projection'
import type { ChannelPolicy } from '@/platform/realtime/channel-policy'
import { createTerritoryApi } from './api'
import type { Pacts, SiteLocator, VillageLocator } from './application/ports'
import { createTerritoryService } from './application/territory-service'
import { TERRITORY_CHANNEL } from './contracts'
import { createDrizzleTerritoryReader } from './infrastructure/drizzle-territory-reader'
import {
  createEventStoreMarchRepository,
  createEventStoreNobilityRepository,
  createEventStoreTileRepository,
} from './infrastructure/event-store-tile-repository'
import { MARCH_EVENT_TYPES } from './infrastructure/marches-projection'
import { territoryProjection } from './infrastructure/territory-projection'
import { createTerritoryHandlers } from './messages'
import { createTerritoryPersonalData } from './personal-data'

export interface TerritoryModuleDeps {
  store: EventStore
  db: Db
  projections: ProjectionRunner
  /** Joueur dont un village ou une colonie occupe une case ; fourni par la Carte. */
  villageOwner: VillageLocator
  /** Villages et colonies de la carte, pour l'unification du territoire ; fourni par la Carte. */
  sites?: SiteLocator
  /** Distribution de la boîte d'envoi, déclenchée par les lectures et les rappels. */
  dispatch?: () => Promise<unknown>
  clock?: () => number
  /** Graine de la carte d'une partie, fournie par le module Parties. */
  seedOf?: (game: string) => Promise<number | null>
  /** Traités entre seigneurs, fournis par la Diplomatie. */
  pacts?: Pacts
  /** Vrai si le joueur voit le détail des troupes ennemies (Intrigue), d'après le Village. */
  spies?: (playerId: string) => Promise<boolean>
  /** Règles des ères de la partie, fournies par le module Parties. */
  civOf?: (game: string) => Promise<boolean>
}

/** Fabrique du module : assemble les adaptateurs, le service, l'API et les gestionnaires. */
export function createTerritoryModule(deps: TerritoryModuleDeps) {
  const { store, db, projections, villageOwner, dispatch, clock, sites } = deps
  const repo = createEventStoreTileRepository(store, deps.seedOf)
  const reader = createDrizzleTerritoryReader(db, projections)
  const marches = createEventStoreMarchRepository(store)
  const nobility = createEventStoreNobilityRepository(store)
  const service = createTerritoryService(repo, reader, villageOwner, {
    dispatch,
    clock,
    marches,
    sites,
    nobility,
    ...(deps.pacts ? { pacts: deps.pacts } : {}),
    ...(deps.spies ? { spies: deps.spies } : {}),
    ...(deps.civOf ? { civOf: deps.civOf } : {}),
  })

  // Canal du territoire : global et discret, comme celui des Succès. Il annonce chaque
  // changement d'une case ; la carte se relit alors.
  const channelPolicy: ChannelPolicy = {
    prefix: TERRITORY_CHANNEL,
    canSubscribe: (channel) => channel === TERRITORY_CHANNEL,
    redact: true,
    // Les cases et les marches : la carte de chacun suit aussi les armées des autres.
    global: { types: [...territoryProjection.eventTypes, ...MARCH_EVENT_TYPES] },
  }

  return {
    api: createTerritoryApi(service, dispatch),
    channelPolicy,
    handlers: createTerritoryHandlers(service),
    personalData: createTerritoryPersonalData(db, projections),
    /** Terres tenues d'une partie, et leur seigneur : un nouveau village s'en écarte. */
    async landsOf(game: string) {
      return (await reader.map(game)).tiles.map((t) => ({ tileId: t.tileId, ownerId: t.ownerId }))
    },
    /** Administration : rend au seigneur d'un lieu conquis les terres qui lui appartiennent. */
    repairConquest: service.repairConquest,
  }
}

export type { TerritoryApi } from './api'
