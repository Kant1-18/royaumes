/**
 * Entrée publique « serveur » du module Village.
 * Avec contracts.ts et ui.tsx, c'est le seul fichier du module qui peut être
 * importé depuis l'extérieur.
 */
import type { EventStore } from '@/platform/event-store/event-store'
import type { ChannelPolicy } from '@/platform/realtime/channel-policy'
import { createRealmApi } from './api'
import { createVillageService, type Relations } from './application/village-service'
import { type Lifestyle, villageChannel } from './contracts'
import { effectsOf } from './domain/lifestyle'
import { createEventStoreVillageRepository } from './infrastructure/event-store-village-repository'
import { createRealmHandlers } from './messages'
import { createRealmPersonalData } from './personal-data'

export interface RealmModuleDeps {
  /** Journal d'événements de la plateforme, fourni par la racine de composition. */
  store: EventStore
  /** Horloge de référence ; l'heure réelle par défaut. */
  clock?: () => number
  /**
   * Distribution de la boîte d'envoi, déclenchée par les consultations du village : elle livre
   * les batailles et les retours d'armées dont le trajet est terminé.
   */
  dispatch?: () => Promise<unknown>
  /**
   * Distribution en arrière-plan, quand le serveur bat lui-même (Railway) : les consultations
   * et les départs d'armées répondent sans l'attendre.
   */
  kick?: () => void
  /** Graine de la carte d'une partie, fournie par le module Parties. */
  seedOf?: (game: string) => Promise<number | null>
  /** Traités entre seigneurs, fournis par la Diplomatie. */
  relations?: Relations
  /** Victoires d'une partie, fournies par le module Parties. */
  victoriesOf?: (game: string) => Promise<readonly string[] | null>
  /** Terres tenues d'une partie, fournies par le Territoire : un nouveau village s'en écarte. */
  landsOf?: (game: string) => Promise<{ tileId: string; ownerId: string }[]>
}

/**
 * Fabrique du module : assemble l'adaptateur, le service, l'API, la règle du canal et les
 * gestionnaires de messages, que la racine de composition confie au distributeur.
 */
export function createRealmModule({
  store,
  clock,
  dispatch,
  kick,
  seedOf,
  relations,
  victoriesOf,
  landsOf,
}: RealmModuleDeps) {
  const repo = createEventStoreVillageRepository(store)
  const service = createVillageService(repo, clock, seedOf, relations, victoriesOf, landsOf)

  // Règle d'accès au canal temps réel : un joueur n'écoute que son propre village.
  const channelPolicy: ChannelPolicy = {
    prefix: 'village-',
    canSubscribe: (channel, userId) => channel === villageChannel(userId),
  }

  return {
    api: createRealmApi(service, dispatch, kick),
    channelPolicy,
    handlers: createRealmHandlers(service),
    personalData: createRealmPersonalData(service),
    /** Fonde le village d'un nouveau siège, sur la carte de sa partie (module Parties). */
    async foundVillage(seatId: string, name: string, lifestyle: Lifestyle, civ = false) {
      const result = await service.foundVillage(seatId, name, lifestyle, civ)
      if (!result.ok) throw new Error(`Village non fondé : ${result.error.code}`)
    },
    /** Commerce et parjure d'un seigneur, annoncés par la Diplomatie. */
    async setRelations(seatId: string, trade: number, perjuredUntil: number | null) {
      await service.execute(seatId, { type: 'SetRelations', trade, perjuredUntil })
    },
    /** Tribut d'un vassal : une part de ses ressources passe à son suzerain. */
    tribute: service.tribute,
    /** Vrai si le seigneur voit le détail des troupes ennemies : le mode de vie Intrigue. */
    async spies(seatId: string) {
      const view = await service.getView(seatId)
      return (
        effectsOf(view?.lifestyle ?? null).seesArmies || view?.feudal?.effects.seesArmies === true
      )
    },
    /** Règles féodales : battement d'un seigneur (sécessions, événements aléatoires). */
    feudalTick: service.feudalTick,
    /** Prestige ou piété accordés, ou dépensés (faux si strict et insuffisants). */
    adjustStanding: service.adjustStanding,
    /** Titre, prestige, capitale et bourgs d'un seigneur ; null sans village. */
    profile: service.profile,
    /** Paix imposée : un bourg passe d'un seigneur à l'autre. */
    cede: service.cede,
    /** Routes commerciales d'un seigneur, recalculées par la Diplomatie. */
    setTradeRoutes: service.setTradeRoutes,
    /** Ce que le juge des victoires sait d'un village : capitale debout, Merveille achevée. */
    async standing(seatId: string) {
      const view = await service.getView(seatId)
      return {
        placed: view !== null && !view.unplaced,
        wonder: view?.wonder.builtAt != null,
        prestige: view?.feudal?.prestige ?? 0,
        era: view?.civ?.era ?? 0,
        project: view?.civ?.projectAt != null,
        holyCity: view?.civ?.holyCityAt != null,
        piety: view?.feudal?.piety ?? 0,
        tradeEarned: view?.trade?.earned ?? 0,
      }
    },
    /** Vrai si le compte a un village dans l'ancienne partie. */
    async hasVillage(playerId: string) {
      return (await service.getView(playerId)) !== null
    },
  }
}

export type { RealmApi } from './api'
// Village extrait dans un service distinct (TD11) : même forme, éléments distants.
export { createRemoteRealmModule, type RemoteRealmDeps } from './remote'
