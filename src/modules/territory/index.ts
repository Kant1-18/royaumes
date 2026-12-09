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
import type { VillageLocator } from './application/ports'
import { createTerritoryService } from './application/territory-service'
import { TERRITORY_CHANNEL } from './contracts'
import { createDrizzleTerritoryReader } from './infrastructure/drizzle-territory-reader'
import {
  createEventStoreMarchRepository,
  createEventStoreTileRepository,
} from './infrastructure/event-store-tile-repository'
import { territoryProjection } from './infrastructure/territory-projection'
import { createTerritoryHandlers } from './messages'
import { createTerritoryPersonalData } from './personal-data'

export interface TerritoryModuleDeps {
  store: EventStore
  db: Db
  projections: ProjectionRunner
  /** Joueur dont un village ou une colonie occupe une case ; fourni par la Carte. */
  villageOwner: VillageLocator
  /** Distribution de la boîte d'envoi, déclenchée par les lectures et les rappels. */
  dispatch?: () => Promise<unknown>
  clock?: () => number
}

/** Fabrique du module : assemble les adaptateurs, le service, l'API et les gestionnaires. */
export function createTerritoryModule(deps: TerritoryModuleDeps) {
  const { store, db, projections, villageOwner, dispatch, clock } = deps
  const repo = createEventStoreTileRepository(store)
  const reader = createDrizzleTerritoryReader(db, projections)
  const marches = createEventStoreMarchRepository(store)
  const service = createTerritoryService(repo, reader, villageOwner, {
    dispatch,
    clock,
    marches,
  })

  // Canal du territoire : global et discret, comme celui des Succès. Il annonce chaque
  // changement d'une case ; la carte se relit alors.
  const channelPolicy: ChannelPolicy = {
    prefix: TERRITORY_CHANNEL,
    canSubscribe: (channel) => channel === TERRITORY_CHANNEL,
    redact: true,
    global: { types: territoryProjection.eventTypes },
  }

  return {
    api: createTerritoryApi(service, dispatch),
    channelPolicy,
    handlers: createTerritoryHandlers(service),
    personalData: createTerritoryPersonalData(db, projections),
  }
}

export type { TerritoryApi } from './api'
