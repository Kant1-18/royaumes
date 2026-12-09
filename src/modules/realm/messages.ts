import type { MessageHandler } from '@/platform/outbox/outbox'
import type { VillageService } from './application/village-service'
import {
  EquipmentResult,
  ExpeditionRecallRequest,
  GarrisonArrivedRequest,
  parseEquipmentTransferId,
  RaidRequest,
  RaidReturnRequest,
  REALM_TOPICS,
  SettlementRequest,
  SiteUnifiedRequest,
  TerritoryReportRequest,
  TileUpdateRequest,
  TransferRequest,
  UnitsReturnRequest,
} from './contracts'
import type { TransferCommand } from './domain/village'

/**
 * Gestionnaires des messages adressés au Village, remis par le distributeur de la boîte
 * d'envoi. Ce fichier joue, pour les messages, le rôle que joue api.ts pour les requêtes HTTP :
 * il traduit un message en appel au service, sans aucune règle métier.
 */
export function createRealmHandlers(service: VillageService): Record<string, MessageHandler> {
  /** Gestionnaire d'un type de mouvement. */
  const handle =
    (type: TransferCommand['type']): MessageHandler =>
    async (message) => {
      // Le contenu d'un message est vérifié comme celui d'une requête : il provient d'un autre
      // module. Un message mal formé lève une erreur, et finira abandonné en lettre morte.
      const { transferId, playerId, resources, replyTo } = TransferRequest.parse(message.payload)
      await service.transfer(playerId, { type, transferId, resources }, replyTo)
    }

  return {
    [REALM_TOPICS.withdraw]: handle('WithdrawResources'),
    [REALM_TOPICS.deposit]: handle('DepositResources'),
    // Guerre : arrivée d'une armée chez le défenseur, puis retour chez l'attaquant.
    [REALM_TOPICS.raid]: (message) => service.defend(RaidRequest.parse(message.payload)),
    [REALM_TOPICS.raidReturn]: (message) =>
      service.returnRaid(RaidReturnRequest.parse(message.payload)),
    // Territoire : cases gagnées ou perdues, rapports de bataille, troupes de retour.
    [REALM_TOPICS.tileUpdate]: (message) =>
      service.fromTerritory(TileUpdateRequest.parse(message.payload), 'tile'),
    [REALM_TOPICS.territoryReport]: (message) =>
      service.fromTerritory(TerritoryReportRequest.parse(message.payload), 'report'),
    [REALM_TOPICS.unitsReturn]: (message) =>
      service.fromTerritory(UnitsReturnRequest.parse(message.payload), 'return'),
    [REALM_TOPICS.expeditionRecall]: (message) =>
      service.fromTerritory(ExpeditionRecallRequest.parse(message.payload), 'recall'),
    [REALM_TOPICS.garrisonArrived]: (message) =>
      service.fromTerritory(GarrisonArrivedRequest.parse(message.payload), 'garrison'),
    [REALM_TOPICS.settlement]: (message) =>
      service.fromTerritory(SettlementRequest.parse(message.payload), 'settlement'),
    [REALM_TOPICS.siteUnified]: (message) =>
      service.fromTerritory(SiteUnifiedRequest.parse(message.payload), 'unify'),
    // Réponse de la Forge au retrait des objets forgés qui équipent un lot d'élite.
    [REALM_TOPICS.equipmentResult]: async (message) => {
      const { transferId, outcome, missing } = EquipmentResult.parse(message.payload)
      const target = parseEquipmentTransferId(transferId)
      // Un identifiant étranger est une anomalie : le message finira en lettre morte.
      if (!target || outcome === 'deposited') {
        throw new Error(`Réponse d'équipement inattendue : ${transferId}`)
      }
      const lacking = Object.values(missing ?? {}).reduce((sum, n) => sum + n, 0)
      await service.equip(target.playerId, target.batchId, outcome, lacking || undefined)
    },
  }
}
