import type { MessageHandler } from '@/platform/outbox/outbox'
import type { TerritoryService } from './application/territory-service'
import { ExpeditionArrival, TERRITORY_TOPICS, WorldReset } from './contracts'

/**
 * Gestionnaires des messages adressés au Territoire : l'arrivée des expéditions envoyées par
 * les villages. Ils ne font que traduire un message en appel au service.
 */
export function createTerritoryHandlers(service: TerritoryService): Record<string, MessageHandler> {
  return {
    [TERRITORY_TOPICS.arrive]: (message) =>
      service.arrive(ExpeditionArrival.parse(message.payload)),
    [TERRITORY_TOPICS.reset]: (message) => service.reset(WorldReset.parse(message.payload)),
  }
}
