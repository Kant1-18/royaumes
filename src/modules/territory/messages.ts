import type { MessageHandler } from '@/platform/outbox/outbox'
import type { TerritoryService } from './application/territory-service'
import {
  Conquest,
  ExpeditionArrival,
  ExpeditionMarch,
  MarchEngaged,
  MarchStep,
  TERRITORY_TOPICS,
  TransferTile,
  UnifyTile,
  WorldReset,
} from './contracts'

/**
 * Gestionnaires des messages adressés au Territoire : l'arrivée des expéditions envoyées par
 * les villages. Ils ne font que traduire un message en appel au service.
 */
export function createTerritoryHandlers(service: TerritoryService): Record<string, MessageHandler> {
  return {
    [TERRITORY_TOPICS.arrive]: (message) =>
      service.arrive(ExpeditionArrival.parse(message.payload)),
    [TERRITORY_TOPICS.reset]: (message) => service.reset(WorldReset.parse(message.payload)),
    // Marche case par case : départ, puis chaque pas.
    [TERRITORY_TOPICS.march]: (message) =>
      service.startMarch(ExpeditionMarch.parse(message.payload)),
    [TERRITORY_TOPICS.step]: (message) => service.step(MarchStep.parse(message.payload)),
    [TERRITORY_TOPICS.engaged]: (message) => service.engaged(MarchEngaged.parse(message.payload)),
    [TERRITORY_TOPICS.unifyTile]: (message) => service.unifyTile(UnifyTile.parse(message.payload)),
    [TERRITORY_TOPICS.conquest]: (message) => service.conquer(Conquest.parse(message.payload)),
    [TERRITORY_TOPICS.transferTile]: (message) =>
      service.transferTile(TransferTile.parse(message.payload)),
  }
}
