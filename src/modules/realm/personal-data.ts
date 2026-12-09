import type { StoredEvent } from '@/platform/event-store/event-store'
import { ERASED_VILLAGE, type PersonalDataContributor } from '@/platform/privacy/privacy'
import type { VillageService } from './application/village-service'
import { villageChannel } from './contracts'

/**
 * Réécriture d'un événement du Village sans les données personnelles du joueur : le nom de
 * son village et de ses colonies, et la devise qu'il lui a donnée. Il figure dans l'événement de fondation, dans son propre flux, et dans les
 * événements de guerre des villages qui l'ont attaqué ou qu'il a attaqués.
 * Elle sert au Village dans le processus, et aux copies relayées d'un Village extrait (TD11).
 */
export function redactVillageEvent(event: StoredEvent, playerId: string) {
  // La devise du village, choisie par le joueur, est effacée de son propre flux.
  if (event.type === 'VillageCustomized' && event.stream === villageChannel(playerId)) {
    const style = event.data.style as Record<string, unknown>
    return style.motto === '' ? null : { ...event.data, style: { ...style, motto: '' } }
  }
  // Le nom de la colonie qu'un colon part fonder, dans le flux du joueur.
  if (event.type === 'ExpeditionSent' && event.stream === villageChannel(playerId)) {
    const settle = event.data.settle as Record<string, unknown> | undefined
    if (!settle || settle.name === ERASED_VILLAGE) return null
    return { ...event.data, settle: { ...settle, name: ERASED_VILLAGE } }
  }
  // Champ du nom à effacer, selon l'événement : null si l'événement ne nomme pas ce joueur.
  const field = (() => {
    if (event.type === 'VillageFounded' && event.stream === villageChannel(playerId)) return 'name'
    if (event.type === 'ColonyFounded' && event.stream === villageChannel(playerId)) return 'name'
    if (event.type === 'RaidLaunched' && event.data.targetId === playerId) return 'targetName'
    if (event.type === 'RaidDefended' && event.data.attackerId === playerId) return 'attackerName'
    if (event.type === 'RaidReturned' && event.data.defenderId === playerId) return 'defenderName'
    if (event.type === 'TerritoryReported' && event.data.opponentId === playerId) {
      return 'opponentName'
    }
    return null
  })()
  if (!field || event.data[field] === ERASED_VILLAGE) return null
  return { ...event.data, [field]: ERASED_VILLAGE }
}

/**
 * Données personnelles du Village : le nom du village, choisi par le joueur.
 * Ce fichier joue, pour les droits des joueurs, le rôle que jouent api.ts pour les requêtes
 * et messages.ts pour la boîte d'envoi.
 */
export function createRealmPersonalData(service: VillageService): PersonalDataContributor {
  return {
    name: 'realm',

    async export(playerId) {
      const view = await service.getView(playerId)
      return view
        ? {
            village: view.name,
            stock: view.stock,
            levels: view.levels,
            army: view.army,
            reports: view.reports,
            style: view.style,
            tiles: view.tiles,
            colonies: view.colonies.map(({ name, tileId, levels }) => ({ name, tileId, levels })),
          }
        : null
    },

    redact: redactVillageEvent,

    // Le journal vient d'être réécrit : les états de village gardés en mémoire portent encore
    // l'ancien nom, et sont oubliés.
    async erase() {
      service.forget()
    },
  }
}
