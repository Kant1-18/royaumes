/**
 * Domaine du Village, selon le modèle decider :
 *   decide(état, commande, maintenant) -> événements ou erreur métier
 *   evolve(état, événement)            -> nouvel état
 * Ce fichier est écrit en TypeScript pur : il n'importe que le catalogue et les règles de
 * guerre du domaine.
 */

import {
  autoPlace,
  buildingBonus,
  PLACED_BUILDINGS,
  placementError,
  placesBuildings,
} from './capital'
import {
  ALLY_DEFENSE_BONUS,
  type Army,
  BANNER_COLORS,
  BARRACKS_SPEEDUP,
  BUILDINGS,
  type Building,
  CATALOG,
  COLONY_BASE_COST,
  COLONY_BUILDINGS,
  COLONY_COST_GROWTH,
  COLONY_LEVEL_RATIO,
  CONQUEST_DEFENSE_FACTOR,
  COST_EXPONENT,
  COST_GROWTH,
  type ColonyBuilding,
  DECISION_COOLDOWN_MS,
  DECISION_RANKS,
  DEFAULT_STYLE,
  EMBLEMS,
  type Equipment,
  FEAST_BONUS,
  FEAST_COST,
  FEAST_MS,
  FEUDAL_DECISIONS,
  GOLD_EXCHANGE,
  GOLD_PER_TRAINING_MINUTE,
  GRAND_PROJECT_COST,
  GRAND_PROJECT_SCIENCE,
  HOLY_CITY_COST,
  HOLY_CITY_GOLD,
  HOLY_CITY_PIETY,
  INSTANT_PRICE_GROWTH,
  LEVY_FOOD_PER_SOLDIER,
  LEVY_SOLDIERS_PER_LAND,
  type Levels,
  type Lifestyle,
  MAX_BATCH,
  MAX_LEVEL,
  MOTTO_MAX,
  ONCE_DECISIONS,
  PERJURY_SURCHARGE,
  REPORTS_KEPT,
  RESOURCES,
  type Resource,
  ROOF_COLORS,
  SEASONS,
  STARTING_LEVELS,
  STARTING_STOCK,
  type Stock,
  TAX_GOLD_PER_LAND,
  TRADE_BONUS,
  UNIT_CATALOG,
  UNITS,
  type Unit,
  VILLAGE_CONQUEST_FORTIFICATION,
  VILLAGE_DECISIONS,
  type VillageDecision,
  type VillageStyle,
  WONDER_BUILDINGS,
  WONDER_COST,
  WONDER_LEVEL,
} from './catalog'
import {
  BASE_SCIENCE,
  BUILDING_ERA,
  buildableTiles,
  COLONY_RANK,
  civRank,
  ERA_COSTS,
  ERA_LEVEL_CAP,
  ERAS,
  eraMight,
  IMPROVEMENTS,
  type Improvement,
  improvementCost,
  improvementError,
  improvementOutput,
  isImprovement,
  UNIT_ERA,
  WONDER_ERA,
} from './civ'
import {
  ALMS_GOLD,
  ALMS_PIETY,
  BASE_PIETY,
  CARD_CHANCE,
  CARD_GAP_MS,
  CARD_KINDS,
  CARD_MS,
  CARDS,
  CASTLE_COST,
  CASTLE_DEFENSE,
  CASTLE_PRESTIGE,
  type CardContext,
  type CardEffect,
  type CardKind,
  CORONATION_BONUS,
  CORONATION_COST,
  CORONATION_PIETY,
  CORONATION_PRESTIGE,
  COUNCIL_LOYALTY,
  COUNCIL_SEATS,
  type CouncilEffects,
  type CouncilSeat,
  councilEffects,
  DISMISS_PRESTIGE,
  DUCAL_LEVY_PER_BOROUGH,
  DUCAL_LEVY_PRESTIGE,
  driftLoyalty,
  type Governor,
  type GovernorTrait,
  governorFor,
  LEDGER_KEPT,
  type LedgerEntry,
  type Modifier,
  type PendingCard,
  PILGRIMAGE_COST,
  PILGRIMAGE_MALUS,
  PILGRIMAGE_MS,
  PILGRIMAGE_PIETY,
  PILGRIMAGE_PRESTIGE,
  PRESTIGE,
  REBEL_LEVY,
  REFORM_LOYALTY,
  REFORM_PRESTIGE,
  SECESSION_CHANCE,
  SECESSION_LOYALTY,
} from './feudal'
import { effectsOf } from './lifestyle'
import { LUXURY_BONUS, SPECIAL_TEXTS, type Special, specialOf, UNIT_SPECIALS } from './resources'
import type { TradeRoute } from './trade'
import {
  addUnits,
  coordinatesOf,
  fight,
  headcount,
  isAfloat,
  marchStepMs,
  missingUnits,
  NO_ARMY,
} from './war'
import {
  COLONY_RANGE,
  canEnter,
  EXPEDITION_RANGE,
  expeditionOrigin,
  type Hex,
  hexDistance,
  hexOf,
  isClaimable,
  isValidPath,
  MAX_MARCH,
  MAX_RAID_MARCH,
  type MapSeed,
  SAPPERS_REQUIRED,
  type Settlement,
  shortestPath,
  terrainOf,
  tileIdOf,
  UNIFIED_REACH,
} from './world'

// ---------------------------------------------------------------------------
// État
// ---------------------------------------------------------------------------

export interface VillageState {
  /** Faux tant que le village n'a pas été fondé. */
  founded: boolean
  /** Mode de vie du seigneur, choisi à l'entrée dans la partie ; absent dans l'archive. */
  lifestyle?: Lifestyle
  /** Case de chaque bâtiment de la capitale, dans une partie (absente dans l'archive). */
  placements?: Partial<Record<Building, string>>
  name: string
  /**
   * Case du village, choisie à la fondation. Null pour un village fondé avant que la case ne
   * soit enregistrée : sa case reste alors celle que donne son identifiant (coordinatesOf).
   */
  home: Hex | null
  /**
   * Village pas encore placé sur la carte courante : après une nouvelle carte, le joueur
   * choisit de rejoindre la partie, et son village reçoit alors une case.
   */
  unplaced?: true
  /** Village tombé aux mains d'un autre joueur : son joueur le replace en rejoignant la carte. */
  ousted?: true
  /** Territoire du village principal unifié : son titre se perd avec le village conquis. */
  villageUnified?: true
  /** Décisions prises, avec l'instant de la dernière : elles ne se reprennent qu'après un délai. */
  decisions?: Partial<Record<VillageDecision, number>>
  /** Grand festin en cours : la production est majorée de FEAST_BONUS entre ces deux instants. */
  feast?: { from: number; until: number }
  /** Traités de commerce en vigueur : chacun majore la production. */
  trade?: number
  /** Parjure : jusqu'à cet instant, les décisions coûtent plus et l'impôt rapporte moins. */
  perjuredUntil?: number
  /**
   * Carte sur laquelle se trouve le village : son numéro (0 pour la carte d'origine) et sa
   * graine, dont découle le terrain de chaque case. Une nouvelle carte remet le compte à zéro.
   */
  world: number
  seed: MapSeed
  /** Stock calculé à l'instant asOf (valeurs décimales conservées). */
  stock: Stock
  levels: Levels
  /** Instant, en millisecondes, auquel le stock a été calculé pour la dernière fois. */
  asOf: number
  /**
   * Mouvements de ressources déjà traités, par identifiant, avec leur issue.
   * Ils rendent les commandes de mouvement idempotentes : un identifiant connu est ignoré.
   */
  transfers: Record<string, TransferOutcome>
  /** Unités présentes au village, entraînement terminé, à l'instant asOf. */
  army: Army
  /** Lots d'unités en cours d'entraînement, dans l'ordre de la file de la caserne. */
  training: TrainingBatch[]
  /** Attaques lancées par le village, dont l'armée n'est pas encore rentrée. */
  campaigns: Record<string, Campaign>
  /**
   * Attaques reçues et déjà livrées, par identifiant : elles rendent la défense idempotente,
   * comme les mouvements de ressources.
   */
  raids: Record<string, true>
  /** Derniers rapports de bataille, du plus récent au plus ancien. */
  reports: RaidReport[]
  /**
   * Lots d'unités d'élite payés, en attente de leur équipement : la Forge doit d'abord
   * retirer de l'inventaire du joueur les objets forgés qui les équipent.
   */
  equipping: Record<string, EquipmentOrder>
  /** Derniers lots refusés faute d'objets forgés, du plus récent au plus ancien. */
  refusals: EquipmentRefusal[]
  /** Historique de la caserne : derniers lots entraînés, achetés ou refusés, récents d'abord. */
  barracksLog?: BarracksRecord[]
  /** Apparence du village, choisie par le joueur. */
  style: VillageStyle
  /** Expéditions parties occuper ou attaquer une case, pas encore arrivées. */
  expeditions: Record<string, Expedition>
  /**
   * Cases de la carte, telles que le Territoire les a annoncées au village : chacune porte
   * le numéro d'ordre de sa dernière annonce, qui écarte une annonce plus ancienne reçue
   * en retard. Une case tenue ajoute sa production à celle du village.
   */
  territory: Record<string, TileHolding>
  /** Retours de troupes et rapports du Territoire déjà enregistrés : ils sont idempotents. */
  settled: Record<string, true>
  /** Colonies du joueur, fondées sur des cases qu'il tenait. */
  colonies: Record<string, Colony>
  /**
   * Rang de noblesse : nombre de territoires unifiés sur la carte courante (le village, puis
   * ses colonies). 1 fait un baron, 6 un roi.
   */
  rank: number
  /** Merveille achevée : son instant. */
  wonderAt?: number
  /** Achats en or de chaque sorte d'unité : chacun renchérit le suivant. */
  instantUses?: Partial<Record<Unit, number>>
  /** Règles Civ (nouvelles parties) : ères, Savoir, aménagements sur le territoire. */
  civ?: true
  /** Règles des ères : étape d'unification du village (1 : baron, 2 : vicomte). */
  villageStage?: number
  /**
   * On ne bâtit que sur les cases que l'on contrôle (unifiées, ou gardées par une troupe) ;
   * la première scierie et la première carrière sont offertes. Villages fondés depuis.
   */
  heldOnly?: true
  /** Aménagements : bâtiments de production, par case, chacun à son niveau. */
  improvements?: Record<string, Improvement>
  /** Ère atteinte, par son rang (0 : Antiquité). */
  era?: number
  /** Savoir accumulé. */
  science?: number
  /** Règles féodales (nouvelles parties) : prestige et piété du seigneur, et leur journal. */
  prestige?: number
  piety?: number
  ledger?: LedgerEntry[]
  /** Château bâti (baron), couronnement (roi), réforme impériale (empereur). */
  castle?: true
  crowned?: true
  reformed?: true
  /** Productions passagères : pèlerinage, quarantaine… */
  modifiers?: Modifier[]
  /** Conseil du royaume : le bourg du gouverneur qui tient chaque siège. */
  council?: Partial<Record<CouncilSeat, string>>
  /** Événement en attente d'une réponse, et instant et sorte du dernier tiré. */
  card?: PendingCard
  lastCardAt?: number
  lastCardKind?: CardKind
  /** Routes commerciales de ses villes, annoncées par la Diplomatie, et l'or qu'elles ont rapporté. */
  routes?: TradeRoute[]
  tradeEarned?: number
  /** Victoires des ères : Grand Projet achevé, Sainte Cité fondée (leurs instants). */
  projectAt?: number
  holyCityAt?: number
}

/** Village secondaire, aux bâtiments de production plafonnés par ceux du village principal. */
export interface Colony {
  colonyId: string
  name: string
  tileId: string
  levels: Levels
  foundedAt: number
  /** Bourg : colonie dont le territoire est unifié. Elle bâtit un rempart, et s'attaque. */
  borough?: true
  /** Garnison du bourg : seule à le défendre contre une conquête. */
  garrison?: Partial<Army>
  /** Bourg pris à un autre joueur : il ne compte pas dans le coût des colonies suivantes. */
  conquered?: true
  /** Règles féodales : gouverneur du bourg, et sécession en cours (ses rebelles). */
  governor?: Governor
  revolt?: { at: number; rebels: Partial<Army> }
}

/** Expédition vers une case de la carte. */
export interface Expedition {
  expeditionId: string
  tileId: string
  /** Case d'où part l'expédition : celle d'une colonie, ou absente pour le village principal. */
  from?: string
  /** Chemin suivi, case par case, jusqu'à la case visée (absent d'une expédition ancienne). */
  path?: string[]
  /** Renfort de la garnison d'un bourg du joueur : la case visée est celle du bourg. */
  garrison?: true
  /**
   * Colon en route pour fonder une colonie sur la case visée : la colonie à fonder, et son
   * coût, payé au départ et rendu si le colon ne peut pas s'installer.
   */
  settle?: SettlerMission
  /** Durée de chaque pas de la marche. */
  stepMs?: number
  units: Partial<Army>
  at: number
  arrivesAt: number
  /** Rappel : instant où l'armée a fait demi-tour, et instant de son retour au village. */
  recalledAt?: number
  returnsAt?: number
}

/** Colonie qu'un colon part fonder. */
export interface SettlerMission {
  colonyId: string
  name: string
  cost: Partial<Stock>
}

/** Case annoncée par le Territoire. */
export interface TileHolding {
  seq: number
  held: boolean
  /** Production de la case, par minute. */
  yield: Partial<Stock>
  /** Terre unifiée : acquise pour de bon, d'où partent les expéditions vers ses environs. */
  unified?: true
}

/** Lot d'unités d'élite payé, qui attend ses objets forgés pour entrer à la caserne. */
export interface EquipmentOrder {
  batchId: string
  unit: Unit
  count: number
  /** Ressources payées, rendues si la Forge ne peut pas fournir les objets. */
  cost: Partial<Stock>
  equipment: Equipment
  at: number
  /** Achat immédiat, payé en or : équipé, le lot rejoint l'armée sans passer par la file. */
  instant?: true
}

/** Lot refusé : l'inventaire de la Forge ne contenait pas assez d'objets. */
export interface EquipmentRefusal {
  unit: Unit
  count: number
  equipment: Equipment
  /** Nombre d'objets manquants. */
  missing: number
  at: number
}

/** Nombre de refus d'équipement conservés. */
const REFUSALS_KEPT = 3

/**
 * Lot de l'historique de la caserne : entraîné (prêt à readyAt), acheté en or, terminé en or,
 * ou refusé faute d'objets forgés.
 */
export interface BarracksRecord {
  unit: Unit
  count: number
  outcome: 'trained' | 'bought' | 'hastened' | 'refused'
  /** Instant où le lot rejoint, ou a rejoint, l'armée ; celui du refus pour un refus. */
  readyAt: number
  /** Refus : l'objet forgé et le nombre qui en manquait. */
  equipment?: Equipment
  missing?: number
  /** Coût rendu, pour un refus ; or payé, pour un achat ou une fin en or. */
  gold?: number
}

/** Nombre de lots gardés dans l'historique de la caserne. */
const BARRACKS_LOG_KEPT = 20

/** Ajoute un lot en tête de l'historique de la caserne. */
const logged = (state: VillageState, record: BarracksRecord) =>
  [record, ...(state.barracksLog ?? [])].slice(0, BARRACKS_LOG_KEPT)

/** Lot d'unités à la caserne : il rejoint l'armée à l'instant readyAt. */
export interface TrainingBatch {
  unit: Unit
  count: number
  readyAt: number
  /** Dans la vue seulement : or qui termine le lot sur-le-champ. */
  gold?: number
}

/** Attaque en cours : l'armée marche vers sa cible, ou en revient. */
export interface Campaign {
  raidId: string
  targetId: string
  targetName: string
  units: Partial<Army>
  at: number
  arrivesAt: number
  returnsAt: number
  /** Chemin suivi jusqu'au village visé, case par case (absent d'un raid ancien). */
  path?: string[]
  stepMs?: number
  /** Case de départ : celle d'une colonie, ou absente pour le village principal. */
  from?: string
  /** Rappel : instant où l'armée a fait demi-tour (returnsAt devient celui de son retour). */
  recalledAt?: number
  /** Bourg visé, par sa case ; absent pour le village principal. */
  site?: string
  /** Conquête du bourg visé, et non pillage. */
  conquest?: true
}

/** Issue d'une bataille, du point de vue du village qui en garde le rapport. */
export type RaidOutcome = 'victory' | 'defeat'

/** Rapport de bataille, conservé par l'attaquant comme par le défenseur. */
export interface RaidReport {
  raidId: string
  role: 'attack' | 'defense'
  opponentId: string
  opponentName: string
  outcome: RaidOutcome
  /** Pertes du village, et pertes de son adversaire. */
  losses: Army
  enemyLosses: Army
  /** Ressources gagnées, à l'attaque, ou perdues, en défense. */
  loot: Partial<Stock>
  at: number
  /** Case disputée, pour une bataille de territoire ; absente pour l'attaque d'un village. */
  tileId?: string
  /** Installation d'un colon : colonie fondée (victoire), ou colon refoulé (défaite). */
  settle?: true
  /** Tentative de conquête du village principal, en défense. */
  conquest?: true
}

/** Issue d'un mouvement de ressources. */
export type TransferOutcome = 'withdrawn' | 'refused' | 'deposited'

/** État d'un village qui n'a encore connu aucun événement. */
export const initialState: VillageState = {
  founded: false,
  name: '',
  home: null,
  world: 0,
  seed: 0,
  stock: { wood: 0, stone: 0, gold: 0, food: 0, iron: 0 },
  levels: {
    sawmill: 0,
    quarry: 0,
    mine: 0,
    forge: 0,
    farm: 0,
    smelter: 0,
    barracks: 0,
    wall: 0,
    harbor: 0,
    library: 0,
    chapel: 0,
  },
  asOf: 0,
  transfers: {},
  army: NO_ARMY,
  training: [],
  campaigns: {},
  raids: {},
  reports: [],
  equipping: {},
  refusals: [],
  style: DEFAULT_STYLE,
  expeditions: {},
  territory: {},
  settled: {},
  colonies: {},
  rank: 0,
}

// ---------------------------------------------------------------------------
// Événements : des faits accomplis, nommés au participe passé
// ---------------------------------------------------------------------------

export type VillageEvent =
  | {
      type: 'VillageFounded'
      data: {
        name: string
        at: number
        home?: Hex
        world?: number
        seed?: MapSeed
        /** Mode de vie du seigneur, choisi à l'entrée dans la partie. */
        lifestyle?: Lifestyle
        /** Cases des bâtiments de départ, posés à la fondation de la capitale. */
        placements?: Partial<Record<Building, string>>
        /** Règles Civ : les aménagements de départ, par case. */
        civ?: true
        improvements?: Record<string, Improvement>
        /** Règles Civ, depuis : bâtir sur ses seules cases contrôlées, premiers bâtiments offerts. */
        heldOnly?: true
        /** Blason tiré au sort à l'arrivée du seigneur ; à défaut, le blason de départ. */
        style?: VillageStyle
      }
    }
  /** Passage à l'ère suivante, contre du Savoir et des ressources. */
  | {
      type: 'EraAdvanced'
      data: { era: number; science: number; cost: Partial<Stock>; at: number }
    }
  /**
   * Nouvelle carte : le village est replacé, ses colonies et ses terres disparaissent, et ses
   * expéditions en route rentrent au village.
   */
  | {
      type: 'VillageRelocated'
      /** home absent : le village attend que son joueur rejoigne la partie (VillageJoined). */
      data: { world: number; seed: MapSeed; home?: Hex; at: number }
    }
  /** Le joueur rejoint la partie en cours : son village reçoit une case de la carte. */
  | { type: 'VillageJoined'; data: { home: Hex; at: number } }
  // Règles féodales : prestige et piété, gouverneurs, conseil, sécessions et événements.
  /** Prestige ou piété accordés ou dépensés par un autre module (guerres, revendications…). */
  | {
      type: 'StandingAdjusted'
      data: { adjustmentId?: string; prestige: number; piety: number; reason: string; at: number }
    }
  /** Gouverneur renvoyé : un autre le remplace. */
  | { type: 'GovernorDismissed'; data: { colonyId: string; governor: Governor; at: number } }
  | {
      type: 'CouncillorAppointed'
      data: { seat: CouncilSeat; colonyId: string | null; at: number }
    }
  /** Un gouverneur déloyal fait sécession : le bourg se soulève. */
  | {
      type: 'BoroughRevolted'
      data: { colonyId: string; rebels: Partial<Army>; at: number }
    }
  /** Bataille contre les rebelles d'un bourg ; victorieuse, un nouveau gouverneur y est nommé. */
  | {
      type: 'RevoltFought'
      data: {
        colonyId: string
        units: Partial<Army>
        victory: boolean
        losses: Army
        rebelLosses: Army
        governor?: Governor
        at: number
      }
    }
  | { type: 'CardDrawn'; data: PendingCard }
  /** Routes commerciales recalculées par la Diplomatie. */
  | { type: 'TradeRoutesChanged'; data: { routes: TradeRoute[]; at: number } }
  | {
      type: 'CardResolved'
      data: {
        cardId: string
        kind: CardKind
        choice: number
        effect: CardEffect
        colonyId?: string
        at: number
      }
    }
  /** Merveille achevée. */
  | { type: 'WonderBuilt'; data: { cost: Partial<Stock>; at: number } }
  /** Relations du seigneur, tenues par la Diplomatie : commerce et parjure. */
  | { type: 'RelationsChanged'; data: { trade: number; perjuredUntil: number | null; at: number } }
  /** Décision du village : son coût, ce qu'elle rapporte, et le festin qu'elle ouvre. */
  | {
      type: 'DecisionTaken'
      data: {
        decision: VillageDecision
        cost: Partial<Stock>
        gain: Partial<Stock>
        units: Partial<Army>
        /** Règles féodales : prestige et piété gagnés (positifs) ou dépensés (négatifs). */
        prestige?: number
        piety?: number
        /** Savoir dépensé (négatif). */
        science?: number
        /** Grand festin : fin de la production majorée. */
        until?: number
        at: number
      }
    }
  /**
   * Village principal conquis : il devient un bourg du vainqueur, ses terres passent à celui-ci,
   * et le vaincu, qui garde bâtiments et ressources, devra replacer son village.
   */
  | {
      type: 'VillageConquered'
      /**
       * unified : le titre du territoire unifié du village se perd avec lui. partial : seules
       * les terres du territoire de la capitale passent au vainqueur (le Territoire les
       * transfère une à une) ; sans lui (conquêtes anciennes), toutes les terres passaient.
       */
      data: {
        raidId: string
        site: string
        to: string
        unified?: true
        partial?: true
        /** Règles des ères : le rang qui reste au vaincu, sans le titre de son village. */
        rank?: number
        at: number
      }
    }
  | {
      type: 'BuildingUpgraded'
      data: {
        building: Building
        toLevel: number
        cost: Partial<Stock>
        at: number
        /** Construction d'un bâtiment posé sur la carte : sa case. */
        tileId?: string
        /**
         * Règles Civ : aménagement bâti ou amélioré, sa case et son propre niveau (toLevel est
         * alors la somme des niveaux des aménagements de cette sorte).
         */
        improvement?: { tileId: string; level: number }
      }
    }
  // Mouvements de ressources demandés par un autre module (TD9). Chacun porte l'identifiant
  // du mouvement, choisi par le demandeur, qui permet d'en reconnaître un doublon.
  | {
      type: 'ResourcesWithdrawn'
      data: { transferId: string; resources: Partial<Stock>; at: number }
    }
  | {
      type: 'WithdrawalRefused'
      data: { transferId: string; missing: Partial<Stock>; at: number }
    }
  | {
      type: 'ResourcesDeposited'
      data: { transferId: string; resources: Partial<Stock>; at: number }
    }
  // Armée : le coût est payé au lancement, les unités rejoignent l'armée à readyAt.
  /** Lot acheté en or : il rejoint l'armée sur-le-champ, sans passer par la file. */
  | {
      type: 'UnitsBought'
      data: { unit: Unit; count: number; cost: Partial<Stock>; at: number; batchId?: string }
    }
  /** Lot de la file terminé en or : la suite de la file avance d'autant. */
  | {
      type: 'TrainingHastened'
      /**
       * unit : la file de cette unité avance seule (chaque unité a sa file) ; sans lui
       * (événements anciens), toute la caserne avançait.
       */
      data: { readyAt: number; gold: number; savedMs: number; unit?: Unit; at: number }
    }
  | {
      type: 'UnitsTrainingStarted'
      data: {
        unit: Unit
        count: number
        cost: Partial<Stock>
        readyAt: number
        at: number
        /** Lot d'unités d'élite dont l'équipement a été fourni ; absent pour une unité simple. */
        batchId?: string
      }
    }
  // Unités d'élite : le coût est payé à la demande, puis la Forge retire les objets forgés
  // de l'inventaire du joueur. Le lot entre alors à la caserne, ou le coût est rendu.
  | {
      type: 'EquipmentRequested'
      data: {
        batchId: string
        unit: Unit
        count: number
        cost: Partial<Stock>
        equipment: Equipment
        at: number
        instant?: true
      }
    }
  | { type: 'EquipmentRefused'; data: { batchId: string; missing: number; at: number } }
  | { type: 'VillageCustomized'; data: { style: VillageStyle; at: number } }
  // Colonies : fondées sur une case tenue, contre des ressources ; leurs bâtiments s'améliorent
  // comme ceux du village principal.
  | {
      type: 'ColonyFounded'
      data: {
        colonyId: string
        name: string
        tileId: string
        cost: Partial<Stock>
        at: number
        /** Colonie fondée par un colon : l'expédition qu'il menait, et sa garnison. */
        expeditionId?: string
        garrison?: Partial<Army>
      }
    }
  /** Le colon n'a pas pu s'installer : le coût de la colonie est rendu, ses troupes rentrent. */
  | {
      type: 'SettlementFailed'
      data: { expeditionId: string; tileId: string; refund: Partial<Stock>; at: number }
    }
  /** Territoire unifié autour du village ou d'une colonie : le joueur monte d'un rang. */
  | {
      type: 'SiteUnified'
      data: {
        unificationId: string
        site: string
        kind: 'village' | 'colony'
        rank: number
        at: number
        /** Règles des ères : étape d'unification du village, et rayon qu'elle unifie. */
        stage?: number
        reach?: number
      }
    }
  | {
      type: 'ColonyUpgraded'
      data: {
        colonyId: string
        building: ColonyBuilding | 'wall'
        toLevel: number
        cost: Partial<Stock>
        at: number
      }
    }
  // Territoire : les troupes quittent le village pour une case de la carte ; le Territoire
  // annonce ensuite au village l'issue de l'expédition, les cases gagnées ou perdues, et le
  // retour des troupes rappelées.
  | {
      type: 'ExpeditionSent'
      data: {
        expeditionId: string
        tileId: string
        from?: string
        path?: string[]
        stepMs?: number
        units: Partial<Army>
        at: number
        arrivesAt: number
        /** Renfort de la garnison d'un bourg du joueur. */
        garrison?: true
        /** Colon en route pour fonder une colonie. */
        settle?: SettlerMission
      }
    }
  /** Rappel d'une expédition en marche : l'armée fait demi-tour. */
  | {
      type: 'ExpeditionRecalled'
      data: { expeditionId: string; returnsAt: number; at: number }
    }
  | {
      type: 'TileUpdated'
      data: {
        tileId: string
        seq: number
        held: boolean
        yield: Partial<Stock>
        unified?: boolean
        at: number
      }
    }
  | { type: 'TerritoryReported'; data: TerritoryReport & { at: number } }
  | { type: 'UnitsReturned'; data: { returnId: string; units: Partial<Army>; at: number } }
  // Guerre : chaque attaque est enregistrée dans le flux de l'attaquant (départ, retour) et
  // dans celui du défenseur (bataille). Les deux villages communiquent par la boîte d'envoi.
  | {
      type: 'RaidLaunched'
      data: {
        raidId: string
        targetId: string
        targetName: string
        units: Partial<Army>
        at: number
        arrivesAt: number
        returnsAt: number
        path?: string[]
        stepMs?: number
        from?: string
        /** Bourg visé, par sa case ; absent pour le village principal. */
        site?: string
        /** Conquête du bourg visé, et non pillage. */
        conquest?: true
      }
    }
  | {
      type: 'RaidDefended'
      data: {
        raidId: string
        attackerId: string
        attackerName: string
        attackers: Partial<Army>
        /** Vrai si l'attaquant l'emporte. */
        victory: boolean
        attackerLosses: Army
        defenderLosses: Army
        loot: Partial<Stock>
        /** Conquête d'un bourg : ses pertes sont celles de sa garnison. */
        site?: string
        conquest?: true
        at: number
      }
    }
  /** Bourg perdu, conquis par un autre joueur : il quitte le village, avec un titre. */
  | {
      type: 'ColonyLost'
      /** rank : règles des ères, le rang qui reste au joueur (sans lui, un rang de moins). */
      data: { colonyId: string; site: string; to: string; rank?: number; at: number }
    }
  /** Bourg conquis : il rejoint le village, bâtiments à zéro, gardé par les survivants. */
  | {
      type: 'ColonyConquered'
      data: { colonyId: string; name: string; tileId: string; garrison: Partial<Army>; at: number }
    }
  /** Renfort arrivé au bourg ; à défaut de bourg, les troupes rejoignent l'armée. */
  | {
      type: 'GarrisonArrived'
      data: { expeditionId: string; site: string; units: Partial<Army>; at: number }
    }
  /** Garnison d'un bourg rappelée : elle rentre au village. */
  | {
      type: 'GarrisonRecalled'
      data: { colonyId: string; returnId: string; units: Partial<Army>; at: number }
    }
  | {
      type: 'RaidReturned'
      data: {
        raidId: string
        defenderId: string
        defenderName: string
        outcome: RaidOutcome
        survivors: Partial<Army>
        attackerLosses: Army
        defenderLosses: Army
        loot: Partial<Stock>
        at: number
      }
    }

// ---------------------------------------------------------------------------
// Commandes : des intentions, nommées à l'impératif
// ---------------------------------------------------------------------------

export type VillageCommand =
  /** home : case choisie par le service parmi les emplacements libres de la carte courante. */
  | {
      type: 'FoundVillage'
      name: string
      home?: Hex
      world?: number
      seed?: MapSeed
      lifestyle?: Lifestyle
      /** Règles Civ : partie fondée après leur arrivée. */
      civ?: boolean
      /** Blason tiré au sort par le service. */
      style?: VillageStyle
    }
  /** Règles Civ : bâtit un aménagement sur une case du territoire. */
  | { type: 'BuildImprovement'; building: Building; tileId: string }
  /** Règles Civ : améliore l'aménagement d'une case. */
  | { type: 'UpgradeImprovement'; tileId: string }
  /** Règles Civ : passe à l'ère suivante. */
  | { type: 'AdvanceEra' }
  /** home absent : le village quitte la carte, jusqu'à ce que son joueur rejoigne la partie. */
  | { type: 'RelocateVillage'; world: number; seed: MapSeed; home?: Hex }
  /** Rejoint la partie en cours : home, case choisie par le service parmi les emplacements libres. */
  | { type: 'JoinWorld'; home: Hex }
  /**
   * Envoie un colon fonder une colonie sur une case lointaine, escorté de troupes qui en
   * deviendront la garnison.
   */
  | {
      type: 'SendSettler'
      expeditionId: string
      colonyId: string
      playerId: string
      tileId: string
      name: string
      /** Escorte du colon. */
      units: Partial<Army>
      path?: string[]
      /** L'or complète les ressources qui manquent. */
      withGold?: boolean
    }
  /** tileId : case où poser le bâtiment, à sa construction (dans une partie). */
  | { type: 'UpgradeBuilding'; building: Building; tileId?: string }
  | {
      type: 'TrainUnits'
      unit: Unit
      count: number
      /** Identifiant du lot, choisi par le service : il désigne la demande d'équipement. */
      batchId?: string
      /** Achat immédiat : l'or remplace le temps d'entraînement, pas les ressources. */
      instant?: boolean
    }
  /** Termine sur-le-champ un lot de la file, désigné par sa fin, contre de l'or. */
  | { type: 'HastenTraining'; readyAt: number; unit?: Unit }
  | {
      type: 'RecordEquipment'
      batchId: string
      /** Réponse de la Forge : objets retirés de l'inventaire, ou refus. */
      outcome: 'withdrawn' | 'refused'
      missing?: number
    }
  | {
      type: 'LaunchRaid'
      raidId: string
      /** Joueur qui attaque : celui dont le village reçoit la commande. */
      attackerId: string
      targetId: string
      /** Nom du village visé, lu par le service ; null si ce village n'existe pas. */
      targetName: string | null
      /** Case du village visé, lue par le service ; à défaut, celle de son identifiant. */
      targetHome?: Hex
      units: Partial<Army>
      /** Chemin tracé jusqu'au village visé ; à défaut, le plus court. */
      path?: string[]
      /** Bourg visé, par sa case ; absent pour le village principal. */
      site?: string
      /** Conquête du bourg visé, et non pillage. */
      conquest?: boolean
    }
  | { type: 'CustomizeVillage'; style: VillageStyle }
  /** Achève la Merveille du village. */
  | { type: 'BuildWonder' }
  /** Prend une décision du village : lever l'impôt, lever le ban ou grand festin. */
  | { type: 'TakeDecision'; decision: VillageDecision }
  /** Relations du seigneur, annoncées par la Diplomatie. */
  | { type: 'SetRelations'; trade: number; perjuredUntil: number | null }
  /**
   * Règles féodales : prestige ou piété accordés (positifs) ou dépensés (négatifs) par un autre
   * module. strict : refusé si le seigneur n'en a pas assez.
   */
  | {
      type: 'AdjustStanding'
      adjustmentId?: string
      prestige?: number
      piety?: number
      reason: string
      strict?: boolean
    }
  | { type: 'DismissGovernor'; colonyId: string }
  | { type: 'AppointCouncillor'; seat: CouncilSeat; colonyId: string | null }
  | { type: 'QuellRevolt'; colonyId: string; units: Partial<Army> }
  /** Battement féodal : sécessions, événements. rolls : tirages au sort, entre 0 et 1. */
  | { type: 'FeudalTick'; rolls: number[]; cardId: string }
  | { type: 'ResolveCard'; cardId: string; choice: number }
  /** Routes commerciales des villes du seigneur, annoncées par la Diplomatie. */
  | { type: 'SetTradeRoutes'; routes: TradeRoute[] }
  /** Paix imposée : le bourg passe au vainqueur (le vaincu le cède, le vainqueur le reçoit). */
  | { type: 'CedeBorough'; site: string; to: string }
  | { type: 'ReceiveBorough'; cessionId: string; site: string; name: string }
  /** Envoie des troupes renforcer la garnison d'un bourg du joueur. */
  | {
      type: 'SendGarrison'
      expeditionId: string
      playerId: string
      colonyId: string
      units: Partial<Army>
      path?: string[]
    }
  /** Rappelle la garnison d'un bourg au village. */
  | { type: 'RecallGarrison'; colonyId: string; returnId: string }
  | {
      type: 'FoundColony'
      colonyId: string
      name: string
      tileId: string
      /** L'or complète les ressources qui manquent. */
      withGold?: boolean
    }
  | { type: 'UpgradeColony'; colonyId: string; building: ColonyBuilding | 'wall' }
  | {
      type: 'SendExpedition'
      expeditionId: string
      /** Joueur qui envoie l'expédition : celui dont le village reçoit la commande. */
      playerId: string
      tileId: string
      units: Partial<Army>
      /**
       * Chemin tracé par le joueur, de la case voisine du village ou d'une colonie jusqu'à la
       * case visée ; à défaut, le plus court chemin depuis le lieu le plus proche.
       */
      path?: string[]
    }
  | TransferCommand
  | RaidCommand
  | TerritoryCommand

/** Rapport d'une bataille de territoire, envoyé par le Territoire à chaque camp. */
export interface TerritoryReport {
  reportId: string
  /** Expédition dont c'est l'issue : elle quitte la liste des expéditions en cours. */
  expeditionId: string | null
  tileId: string
  role: 'attack' | 'defense'
  /** Adversaire ; vide pour une case libre, occupée sans combat. */
  opponentId: string
  opponentName: string
  outcome: RaidOutcome
  losses: Army
  enemyLosses: Army
  /** Combat livré en chemin par un raid vainqueur, qui poursuit sa marche avec ses survivants. */
  continues?: boolean
}

/** Commandes de territoire reçues du module Territoire, par la boîte d'envoi. */
export type TerritoryCommand =
  | {
      type: 'UpdateTile'
      tileId: string
      seq: number
      held: boolean
      yield: Partial<Stock>
      /** Terre unifiée, acquise pour de bon. */
      unified?: boolean
      /** Carte de l'annonce : une annonce d'une carte précédente est ignorée. */
      world?: number
    }
  | ({ type: 'RecordTerritoryReport' } & TerritoryReport)
  | { type: 'ReturnUnits'; returnId: string; units: Partial<Army> }
  /** Le Territoire annonce qu'une expédition rappelée fait demi-tour. */
  | { type: 'RecordRecall'; expeditionId: string; returnsAt: number }
  /** Le Territoire remet au bourg les troupes de renfort arrivées à sa case. */
  | { type: 'RecordGarrison'; expeditionId: string; site: string; units: Partial<Army> }
  /** Le Territoire annonce l'issue de l'installation d'un colon. */
  | {
      type: 'RecordSettlement'
      expeditionId: string
      tileId: string
      outcome: 'founded' | 'failed'
      colonyId: string
      name: string
      /** Escorte du colon, qui devient la garnison de la colonie. */
      garrison: Partial<Army>
      /** Coût payé au départ, rendu en cas d'échec. */
      cost: Partial<Stock>
    }
  /** Le Territoire annonce l'unification du territoire autour d'un lieu du joueur. */
  | {
      type: 'RecordUnification'
      unificationId: string
      site: string
      kind: 'village' | 'colony'
      rank: number
      world: number
      /** Règles des ères : étape d'unification du village, et rayon qu'elle unifie. */
      stage?: number
      reach?: number
    }

/** Commandes de guerre reçues d'un autre village, par la boîte d'envoi. */
export type RaidCommand =
  | {
      type: 'DefendRaid'
      raidId: string
      attackerId: string
      attackerName: string
      units: Partial<Army>
      /** Mode de vie de l'attaquant : il peut majorer son attaque et son butin. */
      attackerLifestyle?: Lifestyle
      /** Attaque et butin de l'attaquant, mode de vie et conseil compris (s'ils sont connus). */
      attackerMight?: number
      attackerLoot?: number
      /** Alliés défensifs du village attaqué : chacun majore sa défense. */
      allies?: number
      /** Bourg attaqué, par sa case ; absent pour le village principal. */
      site?: string
      /**
       * Conquête : d'un bourg, que seule sa garnison défend ; ou, sans site, du village
       * principal, défendu par toute l'armée et des défenses décuplées.
       */
      conquest?: boolean
      /** Case du village principal, lue par le service : celle que prend le conquérant. */
      homeTile?: string
    }
  | {
      type: 'ReturnRaid'
      raidId: string
      defenderId: string
      defenderName: string
      outcome: RaidOutcome
      survivors: Partial<Army>
      attackerLosses: Army
      defenderLosses: Army
      loot: Partial<Stock>
      /**
       * Bourg conquis : il rejoint le village, gardé par les survivants. Un village principal
       * conquis livre aussi les bourgs de son joueur (boroughs), sans garnison.
       */
      conquered?: { site: string; name: string; boroughs?: { site: string; name: string }[] }
    }

/** Commandes de mouvement de ressources, émises par un autre module et non par le joueur. */
export type TransferCommand =
  | { type: 'WithdrawResources'; transferId: string; resources: Partial<Stock> }
  | { type: 'DepositResources'; transferId: string; resources: Partial<Stock> }

// ---------------------------------------------------------------------------
// Résultat d'une décision : des événements, ou une erreur métier
// ---------------------------------------------------------------------------

export type DomainError =
  | { code: 'ALREADY_FOUNDED' }
  | { code: 'NOT_FOUNDED' }
  | { code: 'MAX_LEVEL_REACHED'; building: Building }
  | { code: 'INSUFFICIENT_RESOURCES'; missing: Partial<Stock> }
  | { code: 'BARRACKS_REQUIRED'; unit: Unit; level: number }
  | { code: 'INVALID_COUNT'; max: number }
  | { code: 'BATCH_NOT_FOUND' }
  | { code: 'EMPTY_ARMY' }
  | { code: 'NOT_ENOUGH_UNITS'; missing: Partial<Army> }
  | { code: 'CANNOT_ATTACK_SELF' }
  | { code: 'TARGET_NOT_FOUND' }
  | { code: 'INVALID_STYLE' }
  | { code: 'TILE_NOT_CLAIMABLE' }
  | { code: 'TILE_OUT_OF_RANGE'; range: number }
  | { code: 'INVALID_PATH' }
  | { code: 'SAPPERS_REQUIRED'; count: number }
  | { code: 'TILE_NOT_HELD' }
  | { code: 'TILE_ALREADY_SETTLED' }
  | { code: 'COLONY_NOT_FOUND' }
  | { code: 'COLONY_LEVEL_CAP'; building: ColonyBuilding | 'wall'; max: number }
  /** Le village n'est pas encore placé sur la carte courante : le joueur doit la rejoindre. */
  | { code: 'NOT_PLACED' }
  | { code: 'ALREADY_PLACED' }
  /** Il faut un colon pour fonder une colonie lointaine. */
  | { code: 'SETTLER_REQUIRED' }
  /** Le colon ne part qu'en colonisation : ni expédition, ni raid, ni garnison. */
  | { code: 'SETTLER_RESERVED' }
  /** La mer ne s'atteint qu'en flotte : des navires qui portent toutes les troupes. */
  | { code: 'FLEET_REQUIRED' }
  /** Un bâtiment se pose sur une case proche de la capitale, à sa construction. */
  | { code: 'PLACEMENT_REQUIRED' }
  | { code: 'PLACEMENT_INVALID'; reason: string }
  /** Les navires se construisent au port. */
  | { code: 'HARBOR_REQUIRED'; unit: Unit; level: number }
  /** Un traité interdit d'attaquer ce seigneur. */
  | { code: 'TREATY' }
  /** Règles féodales : prendre une ville demande une guerre déclarée. */
  | { code: 'WAR_REQUIRED' }
  /** Règles Civ : réservé à une ère plus avancée, plafond de l'ère, aménagement inconnu… */
  | { code: 'ERA_REQUIRED'; era: number }
  | { code: 'ERA_CAP'; max: number }
  | { code: 'LAST_ERA' }
  | { code: 'SCIENCE_REQUIRED'; missing: number }
  | { code: 'IMPROVEMENT_NOT_FOUND' }
  | { code: 'USE_IMPROVEMENTS' }
  | { code: 'NOT_AN_IMPROVEMENT' }
  | { code: 'RESOURCE_REQUIRED'; resource: Special }
  | { code: 'CIV_ONLY' }
  /** La décision demande un rang de noblesse plus élevé. */
  | { code: 'TITLE_REQUIRED'; rank: number }
  /** Merveille : déjà achevée, ou capitale encore trop peu développée. */
  | { code: 'WONDER_BUILT' }
  | { code: 'WONDER_LOCKED'; level: number }
  /** Les décisions s'ouvrent avec l'unification du territoire du village. */
  | { code: 'DECISION_LOCKED' }
  /** Décision déjà prise récemment : elle se reprend à readyAt. */
  | { code: 'DECISION_COOLDOWN'; readyAt: number }
  /** Règles féodales. */
  | { code: 'DECISION_DONE' }
  /** Décision d'une victoire qui ne compte pas dans la partie. */
  | { code: 'VICTORY_INACTIVE' }
  | { code: 'NOT_ENOUGH_PRESTIGE'; missing: number }
  | { code: 'NOT_ENOUGH_PIETY'; missing: number }
  | { code: 'GOVERNOR_NOT_FOUND' }
  | { code: 'IN_REVOLT' }
  | { code: 'NO_REVOLT' }
  | { code: 'CARD_NOT_FOUND' }
  | { code: 'INVALID_CHOICE' }

export type Decision = { ok: true; events: VillageEvent[] } | { ok: false; error: DomainError }

// ---------------------------------------------------------------------------
// Production
// ---------------------------------------------------------------------------

/** Vrai si deux positions désignent la même case. */
const sameHex = (a: Hex, b: Hex) => a.x === b.x && a.y === b.y

/** Production par minute de chaque ressource, pour des niveaux donnés. */
export function productionPerMinute(levels: Levels): Stock {
  const rates: Stock = { wood: 0, stone: 0, gold: 0, food: 0, iron: 0 }
  for (const building of BUILDINGS) {
    const { produces, perMinute } = CATALOG[building]
    // Un bâtiment qui ne produit rien, comme la forge, n'entre pas dans la production.
    if (produces) rates[produces] += perMinute * levels[building]
  }
  return rates
}

/**
 * Production des bâtiments de la capitale : chacun produit selon son niveau, majorée par le
 * terrain de sa case et de ses voisines quand il est posé sur la carte.
 */
export function capitalProduction(state: VillageState): Stock {
  // Règles Civ : chaque aménagement produit selon son niveau et son terrain, tant que sa
  // case reste au territoire du joueur.
  if (state.civ) {
    const rates = productionPerMinute({ ...state.levels, ...NO_IMPROVEMENT_LEVELS })
    for (const { output } of activeImprovements(state)) {
      if (output.resource !== 'science' && output.resource !== 'piety') {
        rates[output.resource] += output.amount
      }
    }
    return rates
  }
  const rates = productionPerMinute(state.levels)
  if (!state.placements) return rates
  for (const [building, tileId] of Object.entries(state.placements)) {
    const { produces, perMinute } = CATALOG[building as Building]
    const hex = tileId ? hexOf(tileId) : null
    if (!produces || !hex) continue
    const bonus = buildingBonus(building as Building, hex, state.seed)
    rates[produces] += perMinute * state.levels[building as Building] * bonus
  }
  return rates
}

/** Niveaux nuls pour les bâtiments de production : leurs aménagements produisent à leur place. */
const NO_IMPROVEMENT_LEVELS = Object.fromEntries(IMPROVEMENTS.map((b) => [b, 0]))

/** Cases déjà occupées : bâtiments posés, aménagements et colonies. */
function occupiedTiles(state: VillageState): Set<string> {
  return new Set([
    ...(Object.values(state.placements ?? {}) as string[]),
    ...Object.keys(state.improvements ?? {}),
    ...Object.values(state.colonies).map((colony) => colony.tileId),
  ])
}

/** Règles des ères : rang restant après la perte d'un bourg, ou du village. */
function rankAfterLoss(state: VillageState, lostColony: string | null, village: boolean) {
  const boroughs = Object.values(state.colonies).filter(
    (c) => c.borough && c.colonyId !== lostColony,
  ).length
  // Un village unifié avant les étapes compte comme vicomte.
  const stage = state.villageStage ?? (state.villageUnified ? 2 : 0)
  return civRank(village ? 0 : stage, boroughs)
}

/** Premiers aménagements offerts : la première scierie et la première carrière. */
const FREE_FIRST: readonly Building[] = ['sawmill', 'quarry']
const firstIsFree = (state: VillageState, building: Building) =>
  state.heldOnly === true && FREE_FIRST.includes(building) && copiesOf(state, building) === 0

/** Aménagements déjà bâtis d'une sorte : chacun renchérit le suivant. */
const copiesOf = (state: VillageState, building: Building) =>
  Object.values(state.improvements ?? {}).filter((i) => i.building === building).length

/**
 * Caches des calculs coûteux du territoire, liés aux objets de l'état (immuables : un
 * changement en produit de nouveaux). La plupart des événements ne touchent ni aux cases, ni
 * aux aménagements : rejouer un long journal ne refait plus ces calculs à chaque événement.
 */
const territoryCache = new WeakMap<
  object,
  { boroughs: string; home: Hex | null; heldOnly: boolean; result: Set<string> }
>()
const activeCache = new WeakMap<
  object,
  { territory: Set<string>; seed: MapSeed; result: ReturnType<typeof computeActive> }
>()
const specialsCache = new WeakMap<object, Set<Special>>()
const NO_IMPROVEMENTS = {}

/** Cases du territoire où le joueur bâtit : autour de sa capitale, et ses terres unifiées. */
export function territoryOf(state: VillageState): Set<string> {
  const hit = territoryCache.get(state.territory)
  const heldOnly = state.heldOnly === true
  // Seules les cases des bourgs comptent (et seulement hors des cases contrôlées) : la loyauté
  // d'un gouverneur, qui change à chaque événement, ne défait pas le cache.
  const boroughs = heldOnly
    ? ''
    : Object.values(state.colonies)
        .filter((c) => c.borough)
        .map((c) => c.tileId)
        .join(',')
  if (hit && hit.boroughs === boroughs && hit.home === state.home && hit.heldOnly === heldOnly) {
    return hit.result
  }
  const result = computeTerritory(state)
  territoryCache.set(state.territory, { boroughs, home: state.home, heldOnly, result })
  return result
}

function computeTerritory(state: VillageState): Set<string> {
  if (!state.home) return new Set()
  // Les cases que le joueur contrôle : unifiées, ou gardées par une de ses troupes.
  if (state.heldOnly) {
    return new Set(
      Object.entries(state.territory)
        .filter(([, tile]) => tile.held)
        .map(([tileId]) => tileId),
    )
  }
  const unified = Object.entries(state.territory)
    .filter(([, tile]) => tile.held && tile.unified)
    .map(([tileId]) => tileId)
  const boroughs = Object.values(state.colonies)
    .filter((colony) => colony.borough)
    .map((colony) => hexOf(colony.tileId))
    .filter((hex): hex is Hex => hex !== null)
  return buildableTiles(state.home, unified, boroughs)
}

/** Aménagements qui produisent : ceux dont la case est encore au territoire du joueur. */
export function activeImprovements(state: VillageState) {
  const territory = territoryOf(state)
  const key = state.improvements ?? NO_IMPROVEMENTS
  const hit = activeCache.get(key)
  if (hit && hit.territory === territory && hit.seed === state.seed) return hit.result
  const result = computeActive(state, territory)
  activeCache.set(key, { territory, seed: state.seed, result })
  return result
}

function computeActive(state: VillageState, territory: Set<string>) {
  return Object.entries(state.improvements ?? {}).flatMap(([tileId, improvement]) => {
    const output = territory.has(tileId) ? improvementOutput(improvement, tileId, state.seed) : null
    return output ? [{ tileId, improvement, output }] : []
  })
}

/** Ressources spéciales exploitées : celles des cases qui portent un aménagement actif. */
export function exploitedSpecials(state: VillageState): Set<Special> {
  const active = activeImprovements(state)
  const hit = specialsCache.get(active)
  if (hit) return hit
  const found = new Set<Special>()
  specialsCache.set(active, found)
  for (const { tileId } of active) {
    const hex = hexOf(tileId)
    const special = hex ? specialOf(hex, state.seed) : null
    if (special) found.add(special)
  }
  return found
}

/** Majoration de la production par les ressources de luxe exploitées, toutes différentes. */
function luxuryFactor(state: VillageState) {
  if (!state.civ) return 1
  const luxuries = [...exploitedSpecials(state)].filter((s) => SPECIAL_TEXTS[s].kind === 'luxury')
  return 1 + LUXURY_BONUS * luxuries.length
}

/** Savoir produit par minute : celui de la capitale, et celui des bibliothèques. */
export function scienceRate(state: VillageState): number {
  if (!state.civ) return 0
  let rate = BASE_SCIENCE
  for (const { output } of activeImprovements(state)) {
    if (output.resource === 'science') rate += output.amount
  }
  rate += SCHOLAR_SCIENCE * withTrait(state, 'scholar')
  return rate * traits(state).science
}

/** Production par minute d'un village : ses bâtiments, ses colonies, puis les cases qu'il tient. */
export function ratesOf(state: VillageState): Stock {
  const rates = baseRatesOf(state)
  const factor =
    traits(state).production *
    (1 + TRADE_BONUS * (state.trade ?? 0)) *
    luxuryFactor(state) *
    feudalFactor(state)
  if (factor !== 1) for (const resource of RESOURCES) rates[resource] *= factor
  rates.gold += tradeGold(state)
  return rates
}

/** Or par minute des routes commerciales. */
export const tradeGold = (state: VillageState) =>
  (state.routes ?? []).reduce((sum, route) => sum + route.gold, 0)

/** Production par minute, hors mode de vie. */
function baseRatesOf(state: VillageState): Stock {
  const rates = capitalProduction(state)
  for (const colony of Object.values(state.colonies)) {
    const extra = productionPerMinute(colony.levels)
    for (const resource of RESOURCES) rates[resource] += extra[resource]
  }
  for (const tile of Object.values(state.territory)) {
    if (!tile.held) continue
    for (const [resource, amount] of Object.entries(tile.yield)) {
      rates[resource as Resource] += amount ?? 0
    }
  }
  return rates
}

/**
 * Ajoute au stock la production accumulée entre state.asOf et l'instant at,
 * puis fait de at le nouvel instant de référence.
 * Un nouvel objet est renvoyé : l'état reçu n'est jamais modifié.
 */
export function accrue(state: VillageState, at: number): VillageState {
  if (!state.founded) return state
  let current = state
  if (at > state.asOf) {
    const minutes = (at - state.asOf) / 60_000
    const rates = ratesOf(state)
    // Le grand festin majore la production pendant sa durée.
    const feast = state.feast
    const feasting = feast
      ? Math.max(0, Math.min(at, feast.until) - Math.max(state.asOf, feast.from)) / 60_000
      : 0
    const stock = { ...state.stock }
    const passing = modifierMinutes(state.modifiers, state.asOf, at)
    for (const resource of RESOURCES) {
      stock[resource] += rates[resource] * (minutes + feasting * FEAST_BONUS + passing)
    }
    current = { ...state, stock, asOf: at }
    if (state.civ) {
      current.science = (state.science ?? 0) + scienceRate(state) * minutes
      current.piety = (state.piety ?? 0) + pietyRate(state) * minutes
      if (state.routes && state.routes.length > 0) {
        current.tradeEarned = (state.tradeEarned ?? 0) + tradeGold(state) * minutes
      }
      const modifiers = state.modifiers?.filter((m) => m.until > at)
      if (state.modifiers && modifiers?.length !== state.modifiers.length) {
        if (modifiers && modifiers.length > 0) current.modifiers = modifiers
        else delete current.modifiers
      }
    }
  }
  // Les lots dont l'entraînement est terminé rejoignent l'armée, comme la production
  // rejoint le stock : sans événement, au moment où l'état est calculé.
  const done = current.training.filter((batch) => batch.readyAt <= at)
  if (done.length === 0) return current
  let army = current.army
  for (const batch of done) army = addUnits(army, { [batch.unit]: batch.count })
  return { ...current, army, training: current.training.filter((batch) => batch.readyAt > at) }
}

/** Rapport de l'installation d'un colon : colonie fondée, ou colon refoulé. */
const settleReport = (
  expeditionId: string,
  tileId: string,
  founded: boolean,
  at: number,
): RaidReport => ({
  raidId: `${expeditionId}:settle`,
  role: 'attack',
  opponentId: '',
  opponentName: '',
  outcome: founded ? 'victory' : 'defeat',
  losses: NO_ARMY,
  enemyLosses: NO_ARMY,
  loot: {},
  at,
  tileId,
  settle: true,
})

/** Ajoute un rapport en tête de la liste, et ne conserve que les plus récents. */
const withReport = (reports: RaidReport[], report: RaidReport) =>
  [report, ...reports].slice(0, REPORTS_KEPT)

// ---------------------------------------------------------------------------
// evolve : applique un événement, sans aucune vérification
// ---------------------------------------------------------------------------

export function evolve(state: VillageState, event: VillageEvent): VillageState {
  if (!state.civ && event.type !== 'VillageFounded') return evolveCore(state, event)
  const at = (event.data as { at?: number }).at ?? state.asOf
  const settled = settleGovernors(state, at)
  const next = settleGovernors(evolveCore(settled, event), at)
  return next.civ ? withStanding(settled, next, event) : next
}

function evolveCore(state: VillageState, event: VillageEvent): VillageState {
  switch (event.type) {
    case 'VillageFounded':
      // La fondation repart de l'état initial, complété par le contenu de départ.
      // Les mouvements déjà traités sont conservés : un prélèvement peut avoir été refusé
      // à un joueur qui n'avait pas encore fondé son village.
      return {
        ...initialState,
        founded: true,
        name: event.data.name,
        home: event.data.home ?? null,
        world: event.data.world ?? 0,
        seed: event.data.seed ?? 0,
        ...(event.data.lifestyle ? { lifestyle: event.data.lifestyle } : {}),
        ...(event.data.placements ? { placements: event.data.placements } : {}),
        ...(event.data.civ
          ? { civ: true as const, improvements: event.data.improvements ?? {}, era: 0, science: 0 }
          : {}),
        ...(event.data.heldOnly ? { heldOnly: true as const } : {}),
        ...(event.data.style ? { style: event.data.style } : {}),
        stock: { ...STARTING_STOCK },
        // Le joueur pose lui-même ses premiers aménagements : aucun n'est bâti d'avance.
        levels: event.data.heldOnly
          ? { ...STARTING_LEVELS, ...NO_IMPROVEMENT_LEVELS }
          : { ...STARTING_LEVELS },
        asOf: event.data.at,
        transfers: state.transfers,
        raids: state.raids,
      }

    case 'BuildingUpgraded': {
      // 1. Le stock est d'abord calculé à l'instant de l'amélioration,
      //    avec la production des anciens niveaux.
      const current = accrue(state, event.data.at)
      // 2. Le coût enregistré dans l'événement est déduit du stock.
      const stock = { ...current.stock }
      for (const [resource, amount] of Object.entries(event.data.cost)) {
        stock[resource as Resource] -= amount ?? 0
      }
      // 3. Le nouveau niveau s'applique à partir de cet instant.
      return {
        ...current,
        stock,
        levels: { ...current.levels, [event.data.building]: event.data.toLevel },
        ...(event.data.improvement
          ? {
              improvements: {
                ...(current.improvements ?? {}),
                [event.data.improvement.tileId]: {
                  building: event.data.building,
                  level: event.data.improvement.level,
                },
              },
            }
          : event.data.tileId
            ? {
                placements: {
                  ...(current.placements ?? {}),
                  [event.data.building]: event.data.tileId,
                },
              }
            : {}),
      }
    }

    // Un mouvement est appliqué au stock calculé à l'instant du mouvement, comme un coût.
    case 'ResourcesWithdrawn': {
      const current = accrue(state, event.data.at)
      return {
        ...current,
        stock: addTo(current.stock, event.data.resources, -1),
        transfers: { ...current.transfers, [event.data.transferId]: 'withdrawn' },
      }
    }

    case 'WithdrawalRefused':
      // Un refus ne modifie pas le stock ; il est retenu, pour être répété à l'identique.
      return { ...state, transfers: { ...state.transfers, [event.data.transferId]: 'refused' } }

    case 'ResourcesDeposited': {
      const current = accrue(state, event.data.at)
      return {
        ...current,
        stock: addTo(current.stock, event.data.resources, 1),
        transfers: { ...current.transfers, [event.data.transferId]: 'deposited' },
      }
    }

    case 'UnitsBought': {
      const current = accrue(state, event.data.at)
      const { unit, count, batchId } = event.data
      const equipping = { ...current.equipping }
      if (batchId) delete equipping[batchId]
      // Un achat en or compte pour le prix du suivant ; celui d'une unité d'élite a été compté
      // à sa demande d'équipement.
      const paid = !batchId && (event.data.cost.gold ?? 0) > 0
      return {
        ...(paid ? used(current, unit) : current),
        stock: addTo(current.stock, event.data.cost, -1),
        army: addUnits(current.army, { [unit]: count }),
        equipping,
        barracksLog: logged(current, {
          unit,
          count,
          outcome: 'bought',
          readyAt: event.data.at,
          ...(event.data.cost.gold ? { gold: event.data.cost.gold } : {}),
        }),
      }
    }

    case 'TrainingHastened': {
      const current = accrue(state, event.data.at)
      const { readyAt, gold, savedMs } = event.data
      const batch = current.training.find(
        (b) => b.readyAt === readyAt && (!event.data.unit || b.unit === event.data.unit),
      )
      if (!batch) return current
      // Le lot rejoint l'armée ; les lots suivants de sa file commencent d'autant plus tôt.
      const log = (current.barracksLog ?? []).map((record) =>
        record.outcome === 'trained' && record.readyAt === readyAt && record.unit === batch.unit
          ? { ...record, outcome: 'hastened' as const, readyAt: event.data.at, gold }
          : record,
      )
      return {
        ...used(current, batch.unit),
        barracksLog: log,
        stock: addTo(current.stock, { gold }, -1),
        army: addUnits(current.army, { [batch.unit]: batch.count }),
        training: current.training
          .filter((b) => b !== batch)
          .map((b) =>
            b.readyAt > readyAt && (!event.data.unit || b.unit === batch.unit)
              ? { ...b, readyAt: b.readyAt - savedMs }
              : b,
          ),
      }
    }

    case 'UnitsTrainingStarted': {
      const current = accrue(state, event.data.at)
      const { unit, count, readyAt, batchId } = event.data
      const equipping = { ...current.equipping }
      if (batchId) delete equipping[batchId]
      return {
        ...current,
        stock: addTo(current.stock, event.data.cost, -1),
        training: [...current.training, { unit, count, readyAt }],
        equipping,
        barracksLog: logged(current, { unit, count, outcome: 'trained', readyAt }),
      }
    }

    case 'VillageCustomized':
      return { ...state, style: event.data.style }

    case 'ColonyFounded': {
      const current = accrue(state, event.data.at)
      const { colonyId, name, tileId, at, expeditionId, garrison } = event.data
      const levels = Object.fromEntries(BUILDINGS.map((b) => [b, 0])) as Levels
      // Colonie d'un colon : son expédition s'achève, et son escorte y reste en garnison.
      const expeditions = { ...current.expeditions }
      if (expeditionId) delete expeditions[expeditionId]
      const kept = garrison ? positiveUnits(garrison) : {}
      return {
        ...current,
        ...(expeditionId
          ? { reports: withReport(current.reports, settleReport(expeditionId, tileId, true, at)) }
          : {}),
        stock: addTo(current.stock, event.data.cost, -1),
        expeditions,
        ...(expeditionId
          ? { settled: { ...current.settled, [`${expeditionId}:settle`]: true as const } }
          : {}),
        colonies: {
          ...current.colonies,
          [colonyId]: {
            colonyId,
            name,
            tileId,
            levels,
            foundedAt: at,
            ...(Object.keys(kept).length > 0 ? { garrison: kept } : {}),
          },
        },
      }
    }

    case 'SettlementFailed': {
      const current = accrue(state, event.data.at)
      const { [event.data.expeditionId]: _failed, ...expeditions } = current.expeditions
      return {
        ...current,
        stock: addTo(current.stock, event.data.refund, 1),
        expeditions,
        reports: withReport(
          current.reports,
          settleReport(event.data.expeditionId, event.data.tileId, false, event.data.at),
        ),
        settled: { ...current.settled, [`${event.data.expeditionId}:settle`]: true },
      }
    }

    case 'SiteUnified': {
      const { data } = event
      // Les terres tenues à portée du lieu sont unifiées avec lui : elles deviennent des points
      // de départ des expéditions.
      const site = hexOf(data.site)
      const reach = data.reach ?? (data.kind === 'village' ? EXPEDITION_RANGE : COLONY_RANGE)
      const territory = { ...state.territory }
      for (const [tileId, holding] of Object.entries(territory)) {
        const at = hexOf(tileId)
        if (holding.held && site && at && hexDistance(site, at) <= reach) {
          territory[tileId] = { ...holding, unified: true }
        }
      }
      const colonies = { ...state.colonies }
      for (const colony of Object.values(colonies)) {
        if (data.kind === 'colony' && colony.tileId === data.site) {
          colonies[colony.colonyId] = { ...colony, borough: true }
        }
      }
      return {
        ...state,
        territory,
        colonies,
        ...(data.kind === 'village' ? { villageUnified: true as const } : {}),
        ...(data.kind === 'village' && data.stage ? { villageStage: data.stage } : {}),
        rank: Math.max(state.rank ?? 0, data.rank),
        settled: { ...state.settled, [data.unificationId]: true },
      }
    }

    case 'ColonyLost': {
      // La production du bourg est acquise jusqu'à sa perte.
      const current = accrue(state, event.data.at)
      const { [event.data.colonyId]: _lost, ...colonies } = current.colonies
      return {
        ...current,
        colonies,
        rank: event.data.rank ?? Math.max(0, (current.rank ?? 0) - 1),
      }
    }

    case 'ColonyConquered': {
      const current = accrue(state, event.data.at)
      const { colonyId, name, tileId, garrison, at } = event.data
      const levels = Object.fromEntries(BUILDINGS.map((b) => [b, 0])) as Levels
      return {
        ...current,
        colonies: {
          ...current.colonies,
          [colonyId]: {
            colonyId,
            name,
            tileId,
            levels,
            foundedAt: at,
            borough: true,
            conquered: true,
            garrison: positiveUnits(garrison),
          },
        },
      }
    }

    case 'GarrisonArrived': {
      const current = accrue(state, event.data.at)
      const { expeditionId, site, units } = event.data
      const { [expeditionId]: _done, ...expeditions } = current.expeditions
      const borough = Object.values(current.colonies).find((c) => c.tileId === site && c.borough)
      const settled = { ...current.settled, [`${expeditionId}:garrison`]: true as const }
      // Sans bourg à renforcer (perdu entre-temps), les troupes rejoignent l'armée.
      if (!borough) {
        return { ...current, expeditions, settled, army: addUnits(current.army, units) }
      }
      const garrison = addUnits({ ...NO_ARMY, ...(borough.garrison ?? {}) }, units)
      return {
        ...current,
        expeditions,
        settled,
        colonies: {
          ...current.colonies,
          [borough.colonyId]: { ...borough, garrison: positiveUnits(garrison) },
        },
      }
    }

    case 'GarrisonRecalled': {
      // La garnison rappelée rejoint aussitôt l'armée du village.
      const current = accrue(state, event.data.at)
      const colony = current.colonies[event.data.colonyId]
      if (!colony) return current
      return {
        ...current,
        army: addUnits(current.army, event.data.units),
        colonies: { ...current.colonies, [colony.colonyId]: { ...colony, garrison: {} } },
      }
    }

    case 'ColonyUpgraded': {
      const current = accrue(state, event.data.at)
      const colony = current.colonies[event.data.colonyId]
      if (!colony) return current
      return {
        ...current,
        stock: addTo(current.stock, event.data.cost, -1),
        colonies: {
          ...current.colonies,
          [colony.colonyId]: {
            ...colony,
            levels: { ...colony.levels, [event.data.building]: event.data.toLevel },
          },
        },
      }
    }

    case 'ExpeditionSent': {
      const current = accrue(state, event.data.at)
      const { data } = event
      return {
        ...current,
        army: addUnits(current.army, data.units, -1),
        // Le colon emporte le coût de sa colonie, payé au départ.
        stock: data.settle ? addTo(current.stock, data.settle.cost, -1) : current.stock,
        expeditions: { ...current.expeditions, [data.expeditionId]: { ...data } },
      }
    }

    case 'VillageRelocated': {
      // La production des terres et des colonies est acquise jusqu'à cet instant.
      const current = accrue(state, event.data.at)
      let army = current.army
      let stock = current.stock
      for (const expedition of Object.values(current.expeditions)) {
        army = addUnits(army, { ...NO_ARMY, ...expedition.units })
        // Un colon en route rentre lui aussi : le coût de sa colonie est rendu.
        if (expedition.settle) stock = addTo(stock, expedition.settle.cost, 1)
      }
      const { unplaced: _unplaced, ousted: _ousted, villageUnified: _unified, ...rest } = current
      return {
        ...rest,
        world: event.data.world,
        seed: event.data.seed,
        home: event.data.home ?? null,
        ...(event.data.home ? {} : { unplaced: true as const }),
        stock,
        army,
        expeditions: {},
        territory: {},
        settled: {},
        colonies: {},
        rank: 0,
      }
    }

    case 'EraAdvanced': {
      const current = accrue(state, event.data.at)
      return {
        ...current,
        era: event.data.era,
        science: (current.science ?? 0) - event.data.science,
        stock: addTo(current.stock, event.data.cost, -1),
      }
    }

    case 'WonderBuilt': {
      const current = accrue(state, event.data.at)
      return {
        ...current,
        stock: addTo(current.stock, event.data.cost, -1),
        wonderAt: event.data.at,
      }
    }

    case 'RelationsChanged': {
      const current = accrue(state, event.data.at)
      const { trade, perjuredUntil } = event.data
      const { trade: _t, perjuredUntil: _p, ...rest } = current
      return {
        ...rest,
        ...(trade > 0 ? { trade } : {}),
        ...(perjuredUntil ? { perjuredUntil } : {}),
      }
    }

    case 'DecisionTaken': {
      const current = accrue(state, event.data.at)
      const { decision, cost, gain, units, until, at } = event.data
      const taken: VillageState = {
        ...current,
        stock: addTo(addTo(current.stock, cost, -1), gain, 1),
        army: addUnits(current.army, units),
        decisions: { ...(current.decisions ?? {}), [decision]: at },
        ...(until ? { feast: { from: at, until } } : {}),
      }
      switch (decision) {
        case 'feast':
          return shiftLoyalty(taken, FEAST_LOYALTY)
        case 'tax':
          return shiftLoyalty(taken, TAX_LOYALTY)
        case 'pilgrimage':
          return {
            ...taken,
            modifiers: [
              ...(taken.modifiers ?? []),
              {
                factor: PILGRIMAGE_MALUS,
                from: at,
                until: at + PILGRIMAGE_MS,
                label: 'Pèlerinage',
              },
            ],
          }
        case 'castle':
          return {
            ...taken,
            castle: true,
            levels: { ...taken.levels, wall: Math.min(MAX_LEVEL, taken.levels.wall + 1) },
          }
        case 'coronation':
          return { ...taken, crowned: true }
        case 'imperial_reform':
          return { ...taken, reformed: true }
        case 'grand_project':
          return {
            ...taken,
            projectAt: at,
            science: (taken.science ?? 0) + (event.data.science ?? 0),
          }
        case 'holy_city':
          return { ...taken, holyCityAt: at }
        default:
          return taken
      }
    }

    case 'StandingAdjusted': {
      const current = accrue(state, event.data.at)
      const id = event.data.adjustmentId
      return id ? { ...current, settled: { ...current.settled, [id]: true } } : current
    }

    case 'GovernorDismissed': {
      const colony = state.colonies[event.data.colonyId]
      if (!colony) return state
      return {
        ...state,
        colonies: {
          ...state.colonies,
          [colony.colonyId]: { ...colony, governor: event.data.governor },
        },
      }
    }

    case 'CouncillorAppointed': {
      const { seat, colonyId } = event.data
      const council = Object.fromEntries(
        Object.entries(state.council ?? {}).filter(([s, id]) => s !== seat && id !== colonyId),
      ) as Partial<Record<CouncilSeat, string>>
      if (colonyId) council[seat] = colonyId
      const { council: _old, ...rest } = state
      return Object.keys(council).length > 0 ? { ...rest, council } : rest
    }

    case 'BoroughRevolted': {
      const current = accrue(state, event.data.at)
      const colony = current.colonies[event.data.colonyId]
      if (!colony) return current
      const { governor: _gone, garrison: _turned, ...rest } = colony
      return {
        ...current,
        colonies: {
          ...current.colonies,
          [colony.colonyId]: {
            ...rest,
            revolt: { at: event.data.at, rebels: positiveUnits(event.data.rebels) },
          },
        },
      }
    }

    case 'RevoltFought': {
      const current = accrue(state, event.data.at)
      const colony = current.colonies[event.data.colonyId]
      if (!colony?.revolt) return current
      const { units, losses, rebelLosses, victory, governor } = event.data
      const survivors = addUnits({ ...NO_ARMY, ...units } as Army, losses, -1)
      const army = addUnits(current.army, units, -1)
      if (!victory) {
        const rebels = addUnits({ ...NO_ARMY, ...colony.revolt.rebels } as Army, rebelLosses, -1)
        return {
          ...current,
          army: addUnits(army, survivors),
          colonies: {
            ...current.colonies,
            [colony.colonyId]: {
              ...colony,
              revolt: { ...colony.revolt, rebels: positiveUnits(rebels) },
            },
          },
        }
      }
      const { revolt: _quelled, ...rest } = colony
      return {
        ...current,
        army,
        colonies: {
          ...current.colonies,
          [colony.colonyId]: {
            ...rest,
            garrison: positiveUnits(survivors),
            ...(governor ? { governor } : {}),
          },
        },
      }
    }

    case 'TradeRoutesChanged': {
      const current = accrue(state, event.data.at)
      return { ...current, routes: event.data.routes }
    }

    case 'CardDrawn':
      return {
        ...state,
        card: event.data,
        lastCardAt: event.data.at,
        lastCardKind: event.data.kind,
      }

    case 'CardResolved': {
      const current = accrue(state, event.data.at)
      const { effect, colonyId, at } = event.data
      const { card: _done, ...rest } = current
      const stock = addTo(current.stock, effect.stock ?? {}, 1)
      for (const resource of RESOURCES) stock[resource] = Math.max(0, stock[resource])
      let next: VillageState = {
        ...rest,
        stock,
        army: addUnits(current.army, effect.units ?? {}),
        ...(effect.science ? { science: (current.science ?? 0) + effect.science } : {}),
        ...(effect.modifier
          ? {
              modifiers: [
                ...(current.modifiers ?? []),
                {
                  factor: effect.modifier.factor,
                  from: at,
                  until: at + effect.modifier.hours * 3_600_000,
                  label: effect.modifier.label,
                },
              ],
            }
          : {}),
      }
      next = shiftLoyalty(next, effect.loyalty ?? 0)
      if (colonyId) next = shiftLoyalty(next, effect.governorLoyalty ?? 0, colonyId)
      return next
    }

    case 'VillageJoined': {
      const { unplaced: _unplaced, ousted: _ousted, ...rest } = state
      return { ...rest, home: event.data.home }
    }

    case 'VillageConquered': {
      // La production des terres est acquise jusqu'à la chute ; elles passent au vainqueur.
      const current = accrue(state, event.data.at)
      const { villageUnified, ...rest } = current
      return {
        ...rest,
        home: null,
        unplaced: true,
        ousted: true,
        territory: event.data.partial ? current.territory : {},
        rank: event.data.rank ?? Math.max(0, (current.rank ?? 0) - (villageUnified ? 1 : 0)),
        ...(event.data.rank !== undefined ? { villageStage: 0 } : {}),
      }
    }

    case 'TileUpdated': {
      // La production change à cet instant : celle d'avant est d'abord acquise.
      const current = accrue(state, event.data.at)
      const { tileId, seq, held } = event.data
      const holding: TileHolding = {
        seq,
        held,
        yield: event.data.yield,
        ...(held && event.data.unified ? { unified: true as const } : {}),
      }
      return { ...current, territory: { ...current.territory, [tileId]: holding } }
    }

    case 'TerritoryReported': {
      const current = accrue(state, event.data.at)
      const { data } = event
      // Une bataille de case clôt l'expédition, ou le raid arrêté en chemin ; un raid vainqueur
      // en chemin poursuit sa marche, avec ses seuls survivants.
      const expeditions = { ...current.expeditions }
      const campaigns = { ...current.campaigns }
      const raid = data.expeditionId ? campaigns[data.expeditionId] : undefined
      if (data.continues && raid) {
        const units = addUnits({ ...NO_ARMY, ...raid.units }, data.losses, -1)
        campaigns[raid.raidId] = {
          ...raid,
          units: Object.fromEntries(Object.entries(units).filter(([, n]) => n > 0)),
        }
      } else if (data.expeditionId) {
        delete expeditions[data.expeditionId]
        delete campaigns[data.expeditionId]
      }
      return {
        ...current,
        expeditions,
        campaigns,
        settled: { ...current.settled, [data.reportId]: true },
        // Une case libre revendiquée, sans seigneur à combattre, ne fait pas de rapport (une
        // expédition refoulée en fait un : ses troupes rentrent).
        reports:
          !data.opponentId && data.outcome === 'victory'
            ? current.reports
            : withReport(current.reports, {
                raidId: data.reportId,
                role: data.role,
                opponentId: data.opponentId,
                opponentName: data.opponentName,
                outcome: data.outcome,
                losses: data.losses,
                enemyLosses: data.enemyLosses,
                loot: {},
                at: data.at,
                tileId: data.tileId,
              }),
      }
    }

    case 'UnitsReturned': {
      const current = accrue(state, event.data.at)
      // Le retour d'une expédition rappelée la clôt.
      const expeditions = { ...current.expeditions }
      const campaigns = { ...current.campaigns }
      const [marchId, kind] = event.data.returnId.split(':')
      let stock = current.stock
      if (kind === 'recall' && marchId) {
        // Un colon rappelé rentre avec le coût de sa colonie, qui est rendu.
        const settle = expeditions[marchId]?.settle
        if (settle) stock = addTo(stock, settle.cost, 1)
        delete expeditions[marchId]
        delete campaigns[marchId]
      }
      return {
        ...current,
        stock,
        army: addUnits(current.army, event.data.units),
        expeditions,
        campaigns,
        settled: { ...current.settled, [event.data.returnId]: true },
      }
    }

    case 'ExpeditionRecalled': {
      const expedition = state.expeditions[event.data.expeditionId]
      const campaign = state.campaigns[event.data.expeditionId]
      if (campaign) {
        return {
          ...state,
          campaigns: {
            ...state.campaigns,
            [campaign.raidId]: {
              ...campaign,
              recalledAt: event.data.at,
              returnsAt: event.data.returnsAt,
            },
          },
        }
      }
      if (!expedition) return state
      return {
        ...state,
        expeditions: {
          ...state.expeditions,
          [event.data.expeditionId]: {
            ...expedition,
            recalledAt: event.data.at,
            returnsAt: event.data.returnsAt,
          },
        },
      }
    }

    case 'EquipmentRequested': {
      const current = accrue(state, event.data.at)
      const { data } = event
      return {
        ...(data.instant ? used(current, data.unit) : current),
        stock: addTo(current.stock, data.cost, -1),
        equipping: { ...current.equipping, [data.batchId]: { ...data } },
      }
    }

    case 'EquipmentRefused': {
      const current = accrue(state, event.data.at)
      const { [event.data.batchId]: order, ...equipping } = current.equipping
      if (!order) return current
      return {
        ...current,
        stock: addTo(current.stock, order.cost, 1),
        equipping,
        barracksLog: logged(current, {
          unit: order.unit,
          count: order.count,
          outcome: 'refused',
          readyAt: event.data.at,
          equipment: order.equipment,
          missing: event.data.missing,
        }),
        refusals: [
          {
            unit: order.unit,
            count: order.count,
            equipment: order.equipment,
            missing: event.data.missing,
            at: event.data.at,
          },
          ...current.refusals,
        ].slice(0, REFUSALS_KEPT),
      }
    }

    case 'RaidLaunched': {
      // Les unités quittent l'armée au départ ; elles sont rendues, ou perdues, au retour.
      const current = accrue(state, event.data.at)
      const { raidId } = event.data
      return {
        ...current,
        army: addUnits(current.army, event.data.units, -1),
        campaigns: { ...current.campaigns, [raidId]: { ...event.data } },
      }
    }

    case 'RaidDefended': {
      const current = accrue(state, event.data.at)
      const { data } = event
      // Une conquête n'atteint que la garnison du bourg : l'armée du village est épargnée.
      const colonies = { ...current.colonies }
      if (data.conquest && data.site) {
        for (const colony of Object.values(colonies)) {
          if (colony.tileId !== data.site) continue
          const left = addUnits({ ...NO_ARMY, ...(colony.garrison ?? {}) }, data.defenderLosses, -1)
          colonies[colony.colonyId] = { ...colony, garrison: positiveUnits(left) }
        }
      }
      return {
        ...current,
        colonies,
        army:
          data.conquest && data.site
            ? current.army
            : addUnits(current.army, data.defenderLosses, -1),
        stock: addTo(current.stock, data.loot, -1),
        raids: { ...current.raids, [data.raidId]: true },
        reports: withReport(current.reports, {
          raidId: data.raidId,
          role: 'defense',
          opponentId: data.attackerId,
          opponentName: data.attackerName,
          outcome: data.victory ? 'defeat' : 'victory',
          losses: data.defenderLosses,
          enemyLosses: data.attackerLosses,
          loot: data.loot,
          at: data.at,
          ...(data.conquest && !data.site ? { conquest: true as const } : {}),
        }),
      }
    }

    case 'RaidReturned': {
      const current = accrue(state, event.data.at)
      const { data } = event
      const { [data.raidId]: _returned, ...campaigns } = current.campaigns
      return {
        ...current,
        army: addUnits(current.army, data.survivors),
        stock: addTo(current.stock, data.loot, 1),
        campaigns,
        reports: withReport(current.reports, {
          raidId: data.raidId,
          role: 'attack',
          opponentId: data.defenderId,
          opponentName: data.defenderName,
          outcome: data.outcome,
          losses: data.attackerLosses,
          enemyLosses: data.defenderLosses,
          loot: data.loot,
          at: data.at,
        }),
      }
    }
  }
}

/** Ne garde que les effectifs strictement positifs d'une armée. */
const positiveUnits = (units: Partial<Army>): Partial<Army> =>
  Object.fromEntries(Object.entries(units).filter(([, n]) => (n ?? 0) > 0)) as Partial<Army>

/** Ajoute (sign = 1) ou retire (sign = -1) des quantités à un stock ; renvoie un nouveau stock. */
function addTo(stock: Stock, amounts: Partial<Stock>, sign: 1 | -1): Stock {
  const result = { ...stock }
  for (const [resource, amount] of Object.entries(amounts)) {
    result[resource as Resource] += sign * (amount ?? 0)
  }
  return result
}

/** Coût de la Merveille, allégé par le mode de vie Intendance. */
function wonderCost(state: VillageState): Partial<Stock> {
  const discount = traits(state).buildCost
  return Object.fromEntries(
    Object.entries(WONDER_COST).map(([r, n]) => [r, Math.round(n * discount)]),
  ) as Partial<Stock>
}

/** Effets du mode de vie du village. */
export function traits(state: Pick<VillageState, 'lifestyle'> & Partial<VillageState>) {
  const lifestyle = effectsOf(state.lifestyle)
  // Règles des ères : l'armée se renforce à chaque ère franchie.
  const base = state.civ
    ? { ...lifestyle, attack: lifestyle.attack * eraMight(state.era ?? 0) }
    : lifestyle
  if (!state.civ || !state.council || !state.colonies) return base
  const council = councilEffects(councilMembers(state as VillageState))
  return {
    ...base,
    attack: base.attack * council.attack,
    production: base.production * council.production,
    loot: base.loot * council.loot,
    science: base.science * council.science,
    seesArmies: base.seesArmies || council.seesArmies,
  }
}

// ---------------------------------------------------------------------------
// Règles féodales : prestige, piété, gouverneurs, conseil, événements
// ---------------------------------------------------------------------------

/** Savoir d'un gouverneur érudit, et piété d'un gouverneur pieux, par minute. */
const SCHOLAR_SCIENCE = 0.5
const PIOUS_PIETY = 0.05
/** Chaque bourg en sécession réduit la production de cette part. */
const REVOLT_MALUS = 0.1
/** Chaque gouverneur avide majore l'impôt de cette part. */
const GREEDY_TAX = 0.2
/** Bon soldat : défense du bourg ; bâtisseur : remise sur son rempart. */
const SOLDIER_DEFENSE = 1.25
const BUILDER_DISCOUNT = 0.8
/** Festin, impôt : loyauté gagnée ou perdue par chaque gouverneur. */
const FEAST_LOYALTY = 8
const TAX_LOYALTY = -6

/** Bourgs gouvernés, hors sécession. */
const governed = (state: VillageState) =>
  Object.values(state.colonies).filter((c) => c.borough && c.governor && !c.revolt)

/** Nombre de gouverneurs (hors sécession) qui ont ce trait. */
const withTrait = (state: VillageState, trait: GovernorTrait) =>
  state.civ ? governed(state).filter((c) => c.governor?.traits.includes(trait)).length : 0

/** Traits des titulaires du conseil, par siège. */
function councilMembers(state: VillageState) {
  const members: Partial<Record<CouncilSeat, readonly GovernorTrait[]>> = {}
  for (const seat of COUNCIL_SEATS) {
    const id = state.council?.[seat]
    const colony = id ? state.colonies[id] : undefined
    if (colony?.governor && colony.borough && !colony.revolt) {
      members[seat] = colony.governor.traits
    }
  }
  return members
}

/** Effets du conseil du royaume. */
export const councilOf = (state: VillageState): CouncilEffects =>
  councilEffects(state.civ ? councilMembers(state) : {})

/** Siège du conseil que tient le gouverneur d'un bourg. */
const seatOf = (state: VillageState, colonyId: string) =>
  COUNCIL_SEATS.find((seat) => state.council?.[seat] === colonyId) ?? null

/** Majoration féodale de la production : couronnement, bourgs en sécession. */
function feudalFactor(state: VillageState) {
  if (!state.civ) return 1
  const revolts = Object.values(state.colonies).filter((c) => c.revolt).length
  return (state.crowned ? CORONATION_BONUS : 1) * Math.max(0, 1 - REVOLT_MALUS * revolts)
}

/** Minutes de production gagnées (ou perdues) par les productions passagères. */
function modifierMinutes(modifiers: Modifier[] | undefined, from: number, to: number) {
  let minutes = 0
  for (const m of modifiers ?? []) {
    const overlap = Math.max(0, Math.min(to, m.until) - Math.max(from, m.from)) / 60_000
    minutes += overlap * (m.factor - 1)
  }
  return minutes
}

/** Piété produite par minute : la capitale, les chapelles, et les gouverneurs pieux. */
export function pietyRate(state: VillageState): number {
  if (!state.civ) return 0
  let rate = BASE_PIETY + PIOUS_PIETY * withTrait(state, 'pious')
  for (const { output } of activeImprovements(state)) {
    if (output.resource === 'piety') rate += output.amount
  }
  return rate
}

/** Équilibre vers lequel tend la loyauté du gouverneur d'un bourg. */
export function loyaltyTarget(state: VillageState, colony: Colony, at: number): number {
  const governor = colony.governor
  if (!governor) return 50
  let target = 50 + (governor.mood ?? 0)
  if (governor.traits.includes('loyal')) target += 20
  if (governor.traits.includes('greedy')) target -= 15
  if (governor.traits.includes('ambitious')) target -= 10
  if (governor.traits.includes('pious') && (state.piety ?? 0) >= 200) target += 5
  target += Math.max(-20, Math.min(20, (state.prestige ?? 0) / 50))
  if (seatOf(state, colony.colonyId)) target += COUNCIL_LOYALTY
  if (state.reformed) target += REFORM_LOYALTY
  if (state.perjuredUntil && at < state.perjuredUntil) target -= 20
  return Math.max(0, Math.min(100, Math.round(target)))
}

/** Loyauté du gouverneur d'un bourg à l'instant at. */
export function loyaltyOf(state: VillageState, colony: Colony, at: number): number {
  const governor = colony.governor
  if (!governor) return 0
  return driftLoyalty(governor.loyalty, loyaltyTarget(state, colony, governor.at), governor.at, at)
}

/**
 * Porte la loyauté de chaque gouverneur à l'instant at, nomme un gouverneur dans chaque bourg
 * qui n'en a pas, et libère les sièges du conseil des bourgs perdus ou soulevés.
 */
function settleGovernors(state: VillageState, at: number): VillageState {
  if (!state.civ) return state
  let changed = false
  const colonies = { ...state.colonies }
  for (const colony of Object.values(state.colonies)) {
    if (!colony.borough || colony.revolt) continue
    if (!colony.governor) {
      colonies[colony.colonyId] = { ...colony, governor: governorFor(colony.colonyId, at) }
      changed = true
    } else if (colony.governor.at < at) {
      const loyalty = loyaltyOf(state, colony, at)
      colonies[colony.colonyId] = { ...colony, governor: { ...colony.governor, loyalty, at } }
      changed = true
    }
  }
  let council = state.council
  if (council) {
    const kept = Object.fromEntries(
      Object.entries(council).filter(([, id]) => {
        const colony = id ? colonies[id] : undefined
        return colony?.borough && colony.governor && !colony.revolt
      }),
    )
    if (Object.keys(kept).length !== Object.keys(council).length) {
      council = kept
      changed = true
    }
  }
  if (!changed) return state
  const result = { ...state, colonies }
  if (council && Object.keys(council).length > 0) result.council = council
  else delete result.council
  return result
}

/** Loyauté ajoutée (ou retirée) aux gouverneurs, ou au seul gouverneur d'un bourg. */
function shiftLoyalty(state: VillageState, delta: number, colonyId?: string): VillageState {
  if (!state.civ || delta === 0) return state
  const colonies = { ...state.colonies }
  for (const colony of Object.values(state.colonies)) {
    if (!colony.governor || (colonyId && colony.colonyId !== colonyId)) continue
    const governor = colony.governor
    colonies[colony.colonyId] = {
      ...colony,
      governor: {
        ...governor,
        loyalty: Math.max(0, Math.min(100, governor.loyalty + delta)),
        mood: Math.round((governor.mood ?? 0) + delta / 2),
      },
    }
  }
  return { ...state, colonies }
}

/** Prestige et piété qu'un événement rapporte ou coûte ; earned : majoré par le chancelier. */
function standingOf(
  previous: VillageState,
  event: VillageEvent,
): { prestige: number; piety: number; reason: string; earned?: true } | null {
  switch (event.type) {
    case 'SiteUnified':
      return { prestige: PRESTIGE.unified, piety: 0, reason: 'Unification', earned: true }
    case 'RaidReturned':
      return event.data.outcome === 'victory'
        ? { prestige: PRESTIGE.raidWon, piety: 0, reason: 'Raid victorieux', earned: true }
        : { prestige: PRESTIGE.raidLost, piety: 0, reason: 'Raid repoussé' }
    case 'RaidDefended':
      return event.data.victory
        ? { prestige: PRESTIGE.defenseLost, piety: 0, reason: 'Défaite en défense' }
        : { prestige: PRESTIGE.defended, piety: 0, reason: 'Attaque repoussée', earned: true }
    case 'TerritoryReported':
      return event.data.role === 'attack' &&
        event.data.outcome === 'victory' &&
        event.data.opponentId
        ? { prestige: PRESTIGE.tileWon, piety: 0, reason: 'Case conquise', earned: true }
        : null
    case 'ColonyConquered':
      return { prestige: PRESTIGE.boroughTaken, piety: 0, reason: 'Bourg pris', earned: true }
    case 'ColonyLost':
      return { prestige: PRESTIGE.boroughLost, piety: 0, reason: 'Bourg perdu' }
    case 'VillageConquered':
      return { prestige: PRESTIGE.capitalLost, piety: 0, reason: 'Capitale perdue' }
    case 'DecisionTaken': {
      const { decision, prestige = 0, piety = 0 } = event.data
      const feast = decision === 'feast' ? PRESTIGE.feast : 0
      if (prestige === 0 && piety === 0 && feast === 0) return null
      return { prestige: prestige + feast, piety, reason: DECISION_NAMES[decision] }
    }
    case 'RelationsChanged': {
      const until = event.data.perjuredUntil ?? 0
      return until > (previous.perjuredUntil ?? 0)
        ? { prestige: PRESTIGE.perjury, piety: 0, reason: 'Parjure' }
        : null
    }
    case 'StandingAdjusted':
      return { prestige: event.data.prestige, piety: event.data.piety, reason: event.data.reason }
    case 'GovernorDismissed':
      return { prestige: -DISMISS_PRESTIGE, piety: 0, reason: 'Gouverneur renvoyé' }
    case 'BoroughRevolted':
      return { prestige: PRESTIGE.secession, piety: 0, reason: 'Sécession d’un bourg' }
    case 'RevoltFought':
      return event.data.victory
        ? { prestige: PRESTIGE.revoltQuelled, piety: 0, reason: 'Révolte matée', earned: true }
        : null
    case 'CardResolved': {
      const { prestige = 0, piety = 0 } = event.data.effect
      if (prestige === 0 && piety === 0) return null
      return { prestige, piety, reason: CARDS[event.data.kind].title }
    }
    default:
      return null
  }
}

/** Nom de chaque décision, au journal du prestige. */
const DECISION_NAMES: Record<VillageDecision, string> = {
  tax: 'Impôt',
  levy: 'Levée du ban',
  feast: 'Grand festin',
  alms: 'Aumône',
  pilgrimage: 'Pèlerinage',
  castle: 'Château',
  ducal_levy: 'Ban ducal',
  coronation: 'Couronnement',
  imperial_reform: 'Réforme impériale',
  grand_project: 'Grand Projet',
  holy_city: 'Sainte Cité',
}

/** Applique au nouvel état le prestige et la piété qu'un événement rapporte. */
function withStanding(previous: VillageState, next: VillageState, event: VillageEvent) {
  const change = standingOf(previous, event)
  if (!change) return next
  const factor = change.earned && change.prestige > 0 ? councilOf(previous).prestige : 1
  const prestige = Math.round(change.prestige * factor)
  const entry: LedgerEntry = {
    at: (event.data as { at: number }).at,
    prestige,
    piety: change.piety,
    reason: change.reason,
  }
  return {
    ...next,
    prestige: (next.prestige ?? 0) + prestige,
    piety: Math.max(0, (next.piety ?? 0) + change.piety),
    ledger: [entry, ...(next.ledger ?? [])].slice(0, LEDGER_KEPT),
  }
}

/** Le prestige ou la piété manquent pour payer ce coût (négatif) : l'erreur, ou null. */
function standingError(state: VillageState, prestige = 0, piety = 0): DomainError | null {
  if (prestige < 0 && (state.prestige ?? 0) < -prestige) {
    return { code: 'NOT_ENOUGH_PRESTIGE', missing: Math.ceil(-prestige - (state.prestige ?? 0)) }
  }
  if (piety < 0 && (state.piety ?? 0) < -piety) {
    return { code: 'NOT_ENOUGH_PIETY', missing: Math.ceil(-piety - (state.piety ?? 0)) }
  }
  return null
}

/** Ce qu'un événement sait du village : sa production d'une heure, son gouverneur. */
function cardContext(state: VillageState, colonyId?: string): CardContext {
  const rates = ratesOf(state)
  const hourly = { ...rates }
  for (const resource of RESOURCES) hourly[resource] = rates[resource] * 60
  return { hourly, governor: colonyId ? (state.colonies[colonyId]?.governor?.name ?? null) : null }
}

/** Le stock couvre-t-il les ressources qu'un choix retire ? */
function cardAffordable(stock: Stock, effect: CardEffect) {
  return Object.entries(effect.stock ?? {}).every(
    ([resource, amount]) => (amount ?? 0) >= 0 || stock[resource as Resource] >= -(amount ?? 0),
  )
}

/** Reconstruit l'état d'un village à partir de la suite de ses événements. */
export function replay(events: VillageEvent[]): VillageState {
  return events.reduce(evolve, initialState)
}

// ---------------------------------------------------------------------------
// Coût d'amélioration
// ---------------------------------------------------------------------------

/** Coût pour faire passer un bâtiment du niveau level au niveau level + 1. */
export function upgradeCost(building: Building, level: number, discount = 1): Partial<Stock> {
  const factor = (level + 1) ** COST_EXPONENT * COST_GROWTH ** level * discount
  const cost: Partial<Stock> = {}
  for (const [resource, amount] of Object.entries(CATALOG[building].baseCost)) {
    cost[resource as Resource] = Math.round((amount ?? 0) * factor)
  }
  return cost
}

/** Coût de la fondation d'une colonie, selon le nombre de colonies déjà fondées. */
export function colonyCost(founded: number, discount = 1): Partial<Stock> {
  const factor = COLONY_COST_GROWTH ** founded * discount
  const cost: Partial<Stock> = {}
  for (const [resource, amount] of Object.entries(COLONY_BASE_COST)) {
    cost[resource as Resource] = Math.round((amount ?? 0) * factor)
  }
  return cost
}

/**
 * Colonies fondées par le joueur, et celles que des colons en route vont fonder : elles fixent
 * le coût de la suivante. Les bourgs pris à d'autres joueurs n'y comptent pas.
 */
export const plannedColonies = (state: VillageState) =>
  Object.values(state.colonies).filter((colony) => !colony.conquered).length +
  Object.values(state.expeditions).filter((expedition) => expedition.settle).length

/**
 * Coût payé quand l'or complète les ressources qui manquent : chaque ressource manquante se
 * paie en or, au taux GOLD_EXCHANGE ; l'or lui-même ne se remplace pas. Renvoie le coût
 * réellement prélevé et l'or ajouté ; le stock d'or peut ne pas suffire.
 */
export function topUpWithGold(stock: Stock, cost: Partial<Stock>) {
  const missing = missingFor(stock, cost)
  let extra = 0
  const paid: Partial<Stock> = { ...cost }
  for (const [resource, lack] of Object.entries(missing)) {
    if (resource === 'gold') continue
    const r = resource as Exclude<Resource, 'gold'>
    paid[r] = (cost[r] ?? 0) - (lack ?? 0)
    extra += (lack ?? 0) * GOLD_EXCHANGE[r]
  }
  const gold = Math.ceil(extra)
  if (gold > 0) paid.gold = (cost.gold ?? 0) + gold
  for (const [resource, amount] of Object.entries(paid)) {
    if ((amount ?? 0) <= 0) delete paid[resource as Resource]
  }
  return { cost: paid, gold }
}

/** Niveau maximal d'un bâtiment de colonie : une part du niveau du village principal. */
export const colonyCap = (mainLevel: number) => Math.floor(mainLevel * COLONY_LEVEL_RATIO)

/** Case du village d'un joueur : celle choisie à la fondation, ou celle de son identifiant. */
export const homeOf = (state: VillageState, playerId: string): Hex =>
  state.home ?? coordinatesOf(playerId)

/** Lieux d'où partent les expéditions : le village principal, puis chaque colonie. */
export function settlementsOf(state: VillageState, playerId: string): Settlement[] {
  const result: Settlement[] = [{ hex: homeOf(state, playerId), range: EXPEDITION_RANGE }]
  for (const colony of Object.values(state.colonies)) {
    const hex = hexOf(colony.tileId)
    if (hex) result.push({ hex, range: COLONY_RANGE })
  }
  // Chaque terre unifiée porte les expéditions jusqu'aux deux cases qui l'entourent.
  for (const [tileId, holding] of Object.entries(state.territory)) {
    const hex = holding.held && holding.unified ? hexOf(tileId) : null
    if (hex) result.push({ hex, range: UNIFIED_REACH })
  }
  return result
}

/** Terres que tient le village : ses chemins tracés y circulent librement. */
export const ownedTiles = (state: VillageState) =>
  new Set(Object.entries(state.territory).flatMap(([id, t]) => (t.held ? [id] : [])))

/**
 * Chemin d'une expédition et son lieu de départ : celui tracé par le joueur, s'il est valide,
 * ou le plus court depuis le lieu le plus proche. Une marche ne dépasse pas le double de la
 * portée de son lieu de départ. Null si aucun chemin ne convient.
 */
export function marchOf(
  settlements: Settlement[],
  tile: Hex,
  sappers: number,
  seed: MapSeed,
  requested?: string[],
  limit: (range: number) => number = (range) => Math.min(MAX_MARCH, range * 2),
  /** Armée en flotte : elle traverse l'eau. */
  afloat = false,
  /** Terres du joueur : un chemin tracé y circule sans que ses pas comptent. */
  owned: ReadonlySet<string> = new Set(),
): { origin: Hex; path: Hex[] } | null {
  if (requested) {
    const path = requested.map(hexOf)
    if (path.some((step) => step === null)) return null
    const steps = path as Hex[]
    const last = steps.at(-1)
    if (!last || !sameHex(last, tile) || !steps[0]) return null
    const first = steps[0]
    // Tout lieu voisin de la première case peut être le départ : le premier qui convient.
    const origin = settlements.find(
      (place) =>
        hexDistance(place.hex, first) === 1 &&
        isValidPath(place.hex, steps, sappers, limit(place.range), seed, afloat, (id) =>
          owned.has(id),
        ),
    )
    return origin ? { origin: origin.hex, path: steps } : null
  }
  let best: { origin: Hex; path: Hex[] } | null = null
  for (const place of settlements) {
    const path = shortestPath(
      place.hex,
      tile,
      (h) => canEnter(h, sappers, seed, afloat),
      limit(place.range),
    )
    if (path && (!best || path.length < best.path.length)) best = { origin: place.hex, path }
  }
  return best
}

/** Coût de l'entraînement d'un lot d'unités. */
export function trainingCost(unit: Unit, count: number): Partial<Stock> {
  const cost: Partial<Stock> = {}
  for (const [resource, amount] of Object.entries(UNIT_CATALOG[unit].cost)) {
    cost[resource as Resource] = (amount ?? 0) * count
  }
  return cost
}

/** Facteur du prix en or d'une sorte d'unité, selon ses achats en or passés. */
export const instantFactor = (uses: number) => INSTANT_PRICE_GROWTH ** Math.max(0, uses)

/** Or qui remplace une durée d'entraînement d'une sorte d'unité, achats passés compris. */
export function goldFor(state: Pick<VillageState, 'instantUses'>, unit: Unit, ms: number) {
  const base = goldToHasten(ms)
  return base === 0 ? 0 : Math.ceil(base * instantFactor(state.instantUses?.[unit] ?? 0))
}

/** Compte un achat en or de plus pour une sorte d'unité. */
const used = (state: VillageState, unit: Unit): VillageState => ({
  ...state,
  instantUses: { ...state.instantUses, [unit]: (state.instantUses?.[unit] ?? 0) + 1 },
})

/** Or qui remplace une durée d'entraînement : au moins une pièce dès qu'il reste du temps. */
export function goldToHasten(ms: number) {
  return ms <= 0 ? 0 : Math.max(1, Math.ceil((ms / 60_000) * GOLD_PER_TRAINING_MINUTE))
}

/** Durée d'entraînement d'une unité, réduite par chaque niveau de caserne au-delà du premier. */
export function unitTrainingMs(unit: Unit, barracks: number, pace = 1) {
  return Math.round(
    (UNIT_CATALOG[unit].trainMs * pace) / (1 + BARRACKS_SPEEDUP * Math.max(0, barracks - 1)),
  )
}

/** Fin du lot qui précède celui-ci dans la file de son unité ; null s'il est le premier. */
export function previousInFile(training: readonly TrainingBatch[], batch: TrainingBatch) {
  const before = training
    .filter((b) => b.unit === batch.unit && b.readyAt < batch.readyAt)
    .map((b) => b.readyAt)
  return before.length > 0 ? Math.max(...before) : null
}

/**
 * Fin d'entraînement d'un nouveau lot : chaque unité a sa file à la caserne, indépendante des
 * autres. Le nouveau lot commence à la fin de la file de son unité.
 */
function readyAtFor(state: VillageState, unit: Unit, count: number, now: number) {
  const last = state.training.filter((batch) => batch.unit === unit).at(-1)
  const start = Math.max(now, last?.readyAt ?? now)
  return start + count * unitTrainingMs(unit, state.levels.barracks, traits(state).training)
}

/** Production par minute à l'instant donné, majorée pendant un grand festin. */
function feastRates(state: VillageState, at: number): Stock {
  const rates = ratesOf(state)
  let factor = 1
  if (state.feast && at >= state.feast.from && at < state.feast.until) factor += FEAST_BONUS
  for (const m of state.modifiers ?? []) if (at >= m.from && at < m.until) factor += m.factor - 1
  if (factor === 1) return rates
  const result = { ...rates }
  for (const resource of RESOURCES) result[resource] = rates[resource] * factor
  return result
}

/** Terres unifiées que tient le village : elles fondent l'impôt et la levée du ban. */
const unifiedLands = (state: VillageState) =>
  Object.values(state.territory).filter((tile) => tile.held && tile.unified).length

/** Instant à partir duquel une décision peut être reprise. */
const decisionReadyAt = (state: VillageState, decision: VillageDecision) => {
  const last = state.decisions?.[decision]
  if (ONCE_DECISIONS.includes(decision)) return 0
  return last === undefined
    ? 0
    : last + Math.round(DECISION_COOLDOWN_MS[decision] * traits(state).cooldown)
}

/** Coût et gain d'une décision, selon l'état présent du village. */
/** Coût et gain d'une décision, prestige et piété compris (négatifs : dépensés). */
interface Offer {
  cost: Partial<Stock>
  gain: Partial<Stock>
  units: Partial<Army>
  prestige?: number
  piety?: number
  science?: number
}

function decisionOffer(state: VillageState, decision: VillageDecision, now: number): Offer {
  const offer = baseOffer(state, decision)
  // Le parjure renchérit les décisions et réduit l'impôt.
  if (!state.perjuredUntil || now >= state.perjuredUntil) return offer
  const scale = (stock: Partial<Stock>, factor: number) =>
    Object.fromEntries(
      Object.entries(stock).map(([r, n]) => [r, Math.round((n ?? 0) * factor)]),
    ) as Partial<Stock>
  return {
    ...offer,
    cost: scale(offer.cost, PERJURY_SURCHARGE),
    gain: scale(offer.gain, 1 / PERJURY_SURCHARGE),
  }
}

function baseOffer(state: VillageState, decision: VillageDecision): Offer {
  const lands = Math.max(1, unifiedLands(state))
  switch (decision) {
    case 'tax': {
      const greedy = 1 + GREEDY_TAX * withTrait(state, 'greedy')
      return {
        cost: {},
        gain: { gold: Math.round(lands * TAX_GOLD_PER_LAND * traits(state).tax * greedy) },
        units: {},
      }
    }
    case 'levy': {
      const soldiers = lands * LEVY_SOLDIERS_PER_LAND
      return {
        cost: { food: Math.round(soldiers * LEVY_FOOD_PER_SOLDIER * traits(state).levyCost) },
        gain: {},
        units: { soldier: soldiers },
      }
    }
    case 'feast':
      return { cost: FEAST_COST, gain: {}, units: {} }
    case 'alms':
      return { cost: { gold: ALMS_GOLD }, gain: {}, units: {}, piety: ALMS_PIETY }
    case 'pilgrimage':
      return {
        cost: PILGRIMAGE_COST,
        gain: {},
        units: {},
        piety: PILGRIMAGE_PIETY,
        prestige: PILGRIMAGE_PRESTIGE,
      }
    case 'castle':
      return { cost: CASTLE_COST, gain: {}, units: {}, prestige: -CASTLE_PRESTIGE }
    case 'ducal_levy': {
      const boroughs = Math.max(1, governed(state).length)
      return {
        cost: {},
        gain: {},
        units: { soldier: boroughs * DUCAL_LEVY_PER_BOROUGH },
        prestige: -DUCAL_LEVY_PRESTIGE,
      }
    }
    case 'coronation':
      return {
        cost: CORONATION_COST,
        gain: {},
        units: {},
        piety: -CORONATION_PIETY,
        prestige: CORONATION_PRESTIGE,
      }
    case 'imperial_reform':
      return { cost: {}, gain: {}, units: {}, prestige: -REFORM_PRESTIGE }
    case 'grand_project':
      return { cost: GRAND_PROJECT_COST, gain: {}, units: {}, science: -GRAND_PROJECT_SCIENCE }
    case 'holy_city':
      return { cost: { gold: HOLY_CITY_GOLD }, gain: {}, units: {}, piety: -HOLY_CITY_COST }
  }
}

/** Décision présentée au joueur : ouverte ou non, son délai, son coût et ce qu'elle rapporte. */
export interface VillageDecisionView {
  id: VillageDecision
  /** Ouverte : territoire du village unifié, et rang requis atteint. */
  unlocked: boolean
  /** Rang de noblesse requis (0 : aucun titre). */
  rank: number
  readyAt: number
  cost: Partial<Stock>
  gain: Partial<Stock>
  units: Partial<Army>
  /** Règles féodales : prestige et piété gagnés (positifs) ou dépensés (négatifs). */
  prestige?: number
  piety?: number
  /** Savoir dépensé (négatif). */
  science?: number
  /** Décision unique déjà prise. */
  done?: boolean
  /** Grand festin en cours : sa fin. */
  activeUntil?: number
}

/** Quantités manquantes pour payer un coût ; objet vide si le stock suffit. */
function missingFor(stock: Stock, cost: Partial<Stock>): Partial<Stock> {
  const missing: Partial<Stock> = {}
  for (const [resource, amount] of Object.entries(cost)) {
    const lack = (amount ?? 0) - stock[resource as Resource]
    if (lack > 0) missing[resource as Resource] = Math.ceil(lack)
  }
  return missing
}

// ---------------------------------------------------------------------------
// decide : vérifie une commande et en déduit les événements
// ---------------------------------------------------------------------------

export function decide(state: VillageState, command: VillageCommand, now: number): Decision {
  switch (command.type) {
    case 'FoundVillage':
      if (state.founded) return { ok: false, error: { code: 'ALREADY_FOUNDED' } }
      return {
        ok: true,
        events: [
          {
            type: 'VillageFounded',
            data: {
              name: command.name,
              at: now,
              ...(command.home ? { home: command.home } : {}),
              ...(command.world ? { world: command.world, seed: command.seed ?? 0 } : {}),
              ...(command.lifestyle ? { lifestyle: command.lifestyle } : {}),
              ...(command.style ? { style: command.style } : {}),
              // Règles Civ : les bâtiments de départ sont des aménagements, posés au mieux.
              ...(command.home && command.civ
                ? {
                    civ: true as const,
                    heldOnly: true as const,
                    improvements: {},
                  }
                : {}),
              // Les bâtiments de départ sont posés au mieux autour de la capitale.
              ...(command.home && !command.civ && placesBuildings(command.seed ?? 0)
                ? {
                    placements: autoPlace(
                      BUILDINGS.filter(
                        (b) => STARTING_LEVELS[b] > 0 && PLACED_BUILDINGS.includes(b),
                      ),
                      command.home,
                      command.seed ?? 0,
                    ),
                  }
                : {}),
            },
          },
        ],
      }

    case 'UpgradeBuilding': {
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      if (command.building === 'chapel' && !state.civ) {
        return { ok: false, error: { code: 'CIV_ONLY' } }
      }
      const level = state.levels[command.building]
      if (level >= MAX_LEVEL) {
        return { ok: false, error: { code: 'MAX_LEVEL_REACHED', building: command.building } }
      }
      // Règles Civ : les bâtiments de production sont des aménagements ; les autres suivent
      // l'ère, et se posent sur le territoire.
      if (state.civ) {
        if (isImprovement(command.building))
          return { ok: false, error: { code: 'USE_IMPROVEMENTS' } }
        const era = state.era ?? 0
        if (BUILDING_ERA[command.building] > era) {
          return { ok: false, error: { code: 'ERA_REQUIRED', era: BUILDING_ERA[command.building] } }
        }
        const max = ERA_LEVEL_CAP[era] ?? MAX_LEVEL
        if (level >= max) return { ok: false, error: { code: 'ERA_CAP', max } }
      }
      // Dans une partie, un bâtiment se pose sur une case proche de la capitale, à sa
      // construction : son terrain, et celui de ses voisines, en augmentent la production.
      const { building } = command
      const placing =
        placesBuildings(state.seed) &&
        PLACED_BUILDINGS.includes(building) &&
        !state.placements?.[building]
      if (placing) {
        if (!command.tileId) return { ok: false, error: { code: 'PLACEMENT_REQUIRED' } }
        const taken = [
          ...(Object.values(state.placements ?? {}) as string[]),
          ...Object.values(state.colonies).map((colony) => colony.tileId),
        ]
        const reason = state.civ
          ? improvementError(
              building,
              command.tileId,
              homeOf(state, ''),
              state.seed,
              occupiedTiles(state),
              territoryOf(state),
            )
          : placementError(building, command.tileId, homeOf(state, ''), state.seed, taken)
        if (reason) return { ok: false, error: { code: 'PLACEMENT_INVALID', reason } }
      }
      // Le stock est évalué à l'instant de la commande, production comprise.
      const current = accrue(state, now)
      const cost = upgradeCost(building, level, traits(state).buildCost)
      const missing = missingFor(current.stock, cost)
      if (Object.keys(missing).length > 0) {
        return { ok: false, error: { code: 'INSUFFICIENT_RESOURCES', missing } }
      }
      // Le coût est enregistré dans l'événement : si la règle de coût change
      // plus tard, les améliorations passées resteront rejouées à l'identique.
      return {
        ok: true,
        events: [
          {
            type: 'BuildingUpgraded',
            data: {
              building,
              toLevel: level + 1,
              cost,
              at: now,
              ...(placing && command.tileId ? { tileId: command.tileId } : {}),
            },
          },
        ],
      }
    }

    case 'WithdrawResources': {
      // Idempotence : un mouvement déjà traité ne produit aucun nouvel événement.
      if (command.transferId in state.transfers) return { ok: true, events: [] }
      // Le stock est évalué à l'instant du prélèvement, production comprise. Un village
      // qui n'est pas fondé a un stock nul : le prélèvement y est simplement refusé.
      const missing = missingFor(accrue(state, now).stock, command.resources)
      const { transferId, resources } = command
      // Un stock insuffisant n'est pas une erreur, mais un refus enregistré comme un fait :
      // il pourra ainsi être répété à l'identique si la commande est reçue une seconde fois.
      return {
        ok: true,
        events:
          Object.keys(missing).length > 0
            ? [{ type: 'WithdrawalRefused', data: { transferId, missing, at: now } }]
            : [{ type: 'ResourcesWithdrawn', data: { transferId, resources, at: now } }],
      }
    }

    case 'TrainUnits': {
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      const { unit, count } = command
      const required = UNIT_CATALOG[unit].barracks
      if (state.levels.barracks < required) {
        return { ok: false, error: { code: 'BARRACKS_REQUIRED', unit, level: required } }
      }
      if (state.civ && UNIT_ERA[unit] > (state.era ?? 0)) {
        return { ok: false, error: { code: 'ERA_REQUIRED', era: UNIT_ERA[unit] } }
      }
      // Règles des ères : certaines unités demandent une ressource stratégique exploitée.
      const needs = UNIT_SPECIALS[unit]
      if (state.civ && needs && !exploitedSpecials(state).has(needs)) {
        return { ok: false, error: { code: 'RESOURCE_REQUIRED', resource: needs } }
      }
      const harbor = UNIT_CATALOG[unit].harbor ?? 0
      if (state.levels.harbor < harbor) {
        return { ok: false, error: { code: 'HARBOR_REQUIRED', unit, level: harbor } }
      }
      if (!Number.isInteger(count) || count < 1 || count > MAX_BATCH) {
        return { ok: false, error: { code: 'INVALID_COUNT', max: MAX_BATCH } }
      }
      const current = accrue(state, now)
      // L'achat immédiat paie en or le temps d'entraînement, en plus des ressources du lot.
      const gold = command.instant
        ? goldFor(
            state,
            unit,
            count * unitTrainingMs(unit, state.levels.barracks, traits(state).training),
          )
        : 0
      const base = trainingCost(unit, count)
      const cost = gold > 0 ? { ...base, gold: (base.gold ?? 0) + gold } : base
      const missing = missingFor(current.stock, cost)
      if (Object.keys(missing).length > 0) {
        return { ok: false, error: { code: 'INSUFFICIENT_RESOURCES', missing } }
      }
      // Une unité d'élite attend d'abord ses objets forgés : la Forge les retirera de
      // l'inventaire du joueur, et le lot n'entrera à la caserne qu'à sa réponse.
      const { equipment } = UNIT_CATALOG[unit]
      if (equipment) {
        const batchId = command.batchId ?? `batch-${now}`
        return {
          ok: true,
          events: [
            {
              type: 'EquipmentRequested',
              data: {
                batchId,
                unit,
                count,
                cost,
                equipment,
                at: now,
                ...(command.instant ? { instant: true as const } : {}),
              },
            },
          ],
        }
      }
      if (command.instant) {
        return { ok: true, events: [{ type: 'UnitsBought', data: { unit, count, cost, at: now } }] }
      }
      const readyAt = readyAtFor(current, unit, count, now)
      return {
        ok: true,
        events: [{ type: 'UnitsTrainingStarted', data: { unit, count, cost, readyAt, at: now } }],
      }
    }

    case 'HastenTraining': {
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      const current = accrue(state, now)
      const batch = current.training.find(
        (b) => b.readyAt === command.readyAt && (!command.unit || b.unit === command.unit),
      )
      if (!batch) return { ok: false, error: { code: 'BATCH_NOT_FOUND' } }
      // Le lot ne commence qu'à la fin du précédent de sa file : seul son propre temps restant
      // se paie.
      const savedMs = batch.readyAt - Math.max(now, previousInFile(current.training, batch) ?? now)
      const gold = goldFor(current, batch.unit, savedMs)
      const missing = missingFor(current.stock, { gold })
      if (Object.keys(missing).length > 0) {
        return { ok: false, error: { code: 'INSUFFICIENT_RESOURCES', missing } }
      }
      return {
        ok: true,
        events: [
          {
            type: 'TrainingHastened',
            data: { readyAt: batch.readyAt, gold, savedMs, unit: batch.unit, at: now },
          },
        ],
      }
    }

    case 'CustomizeVillage': {
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      const { style } = command
      const valid =
        style.banner in BANNER_COLORS &&
        style.roof in ROOF_COLORS &&
        (style.roof2 === undefined || style.roof2 in ROOF_COLORS) &&
        style.emblem in EMBLEMS &&
        SEASONS.includes(style.season) &&
        style.motto.length <= MOTTO_MAX
      if (!valid) return { ok: false, error: { code: 'INVALID_STYLE' } }
      return {
        ok: true,
        events: [
          {
            type: 'VillageCustomized',
            data: { style: { ...style, motto: style.motto.trim() }, at: now },
          },
        ],
      }
    }

    case 'FoundColony': {
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      if (state.unplaced) return { ok: false, error: { code: 'NOT_PLACED' } }
      // Règles des ères : les colonies s'ouvrent avec le titre de vicomte.
      if (state.civ && (state.rank ?? 0) < COLONY_RANK) {
        return { ok: false, error: { code: 'TITLE_REQUIRED', rank: COLONY_RANK } }
      }
      const colonies = Object.values(state.colonies)
      if (colonies.some((colony) => colony.tileId === command.tileId)) {
        return { ok: false, error: { code: 'TILE_ALREADY_SETTLED' } }
      }
      // Une colonie se fonde sur une case que le joueur tient, garnison en place, et à terre.
      const site = hexOf(command.tileId)
      if (site && terrainOf(site, state.seed) === 'water') {
        return { ok: false, error: { code: 'TILE_NOT_CLAIMABLE' } }
      }
      if (!state.territory[command.tileId]?.held) {
        return { ok: false, error: { code: 'TILE_NOT_HELD' } }
      }
      const current = accrue(state, now)
      const base = colonyCost(plannedColonies(state), traits(state).colonyCost)
      const cost = command.withGold ? topUpWithGold(current.stock, base).cost : base
      const missing = missingFor(current.stock, cost)
      if (Object.keys(missing).length > 0) {
        return { ok: false, error: { code: 'INSUFFICIENT_RESOURCES', missing } }
      }
      const { colonyId, tileId } = command
      return {
        ok: true,
        events: [
          {
            type: 'ColonyFounded',
            data: { colonyId, name: command.name.trim(), tileId, cost, at: now },
          },
        ],
      }
    }

    case 'UpgradeColony': {
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      const colony = state.colonies[command.colonyId]
      // Le rempart n'est permis qu'au bourg, dont le territoire est unifié.
      const allowed =
        command.building === 'wall'
          ? colony?.borough === true
          : COLONY_BUILDINGS.includes(command.building)
      if (!colony || !allowed) {
        return { ok: false, error: { code: 'COLONY_NOT_FOUND' } }
      }
      // Règles des ères : la production d'un bourg vient de ses aménagements, posés autour de
      // lui ; seul son rempart s'améliore ici.
      if (state.civ && command.building !== 'wall') {
        return { ok: false, error: { code: 'USE_IMPROVEMENTS' } }
      }
      if (colony.revolt) return { ok: false, error: { code: 'IN_REVOLT' } }
      const { building } = command
      const level = colony.levels[building]
      // Toute proportion gardée : le bâtiment ne dépasse pas la moitié de son modèle principal.
      const max = colonyCap(state.levels[building])
      if (level >= max) return { ok: false, error: { code: 'COLONY_LEVEL_CAP', building, max } }
      const current = accrue(state, now)
      const cost = upgradeCost(building, level, colonyDiscount(state, colony))
      const missing = missingFor(current.stock, cost)
      if (Object.keys(missing).length > 0) {
        return { ok: false, error: { code: 'INSUFFICIENT_RESOURCES', missing } }
      }
      return {
        ok: true,
        events: [
          {
            type: 'ColonyUpgraded',
            data: { colonyId: colony.colonyId, building, toLevel: level + 1, cost, at: now },
          },
        ],
      }
    }

    case 'SendExpedition': {
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      if (state.unplaced) return { ok: false, error: { code: 'NOT_PLACED' } }
      if ((command.units.settler ?? 0) > 0) {
        return { ok: false, error: { code: 'SETTLER_RESERVED' } }
      }
      const tile = hexOf(command.tileId)
      if (!tile || !isClaimable(tile, state.seed)) {
        return { ok: false, error: { code: 'TILE_NOT_CLAIMABLE' } }
      }
      const units = Object.fromEntries(
        Object.entries(command.units).filter(([, count]) => (count ?? 0) > 0),
      ) as Partial<Army>
      if (headcount(units) === 0) return { ok: false, error: { code: 'EMPTY_ARMY' } }
      const current = accrue(state, now)
      const missing = missingUnits(current.army, units)
      if (Object.keys(missing).length > 0) {
        return { ok: false, error: { code: 'NOT_ENOUGH_UNITS', missing } }
      }
      // La montagne ne s'atteint, et ne s'occupe, qu'avec assez de sapeurs.
      const sappers = units.sapper ?? 0
      const needed = SAPPERS_REQUIRED[terrainOf(tile, state.seed)] ?? 0
      if (sappers < needed) return { ok: false, error: { code: 'SAPPERS_REQUIRED', count: needed } }
      // La case visée doit être à portée du village ou d'une colonie.
      const settlements = settlementsOf(state, command.playerId)
      if (!expeditionOrigin(settlements, tile)) {
        return { ok: false, error: { code: 'TILE_OUT_OF_RANGE', range: EXPEDITION_RANGE } }
      }
      // La mer ne s'atteint, et ne se tient, qu'en flotte : des navires qui portent les troupes.
      const afloat = isAfloat(units)
      if (terrainOf(tile, state.seed) === 'water' && !afloat) {
        return { ok: false, error: { code: 'FLEET_REQUIRED' } }
      }
      const march = marchOf(
        settlements,
        tile,
        sappers,
        state.seed,
        command.path,
        undefined,
        afloat,
        ownedTiles(state),
      )
      if (!march) return { ok: false, error: { code: 'INVALID_PATH' } }
      const home = homeOf(state, command.playerId)
      const from = sameHex(march.origin, home) ? undefined : tileIdOf(march.origin)
      const stepMs = marchStepMs(units, march.path.length)
      return {
        ok: true,
        events: [
          {
            type: 'ExpeditionSent',
            data: {
              expeditionId: command.expeditionId,
              tileId: command.tileId,
              ...(from ? { from } : {}),
              path: march.path.map(tileIdOf),
              stepMs,
              units,
              at: now,
              arrivesAt: now + stepMs * march.path.length,
            },
          },
        ],
      }
    }

    case 'SendGarrison': {
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      if (state.unplaced) return { ok: false, error: { code: 'NOT_PLACED' } }
      if ((command.units.settler ?? 0) > 0) {
        return { ok: false, error: { code: 'SETTLER_RESERVED' } }
      }
      const colony = state.colonies[command.colonyId]
      const tile = colony ? hexOf(colony.tileId) : null
      if (!colony?.borough || !tile) return { ok: false, error: { code: 'COLONY_NOT_FOUND' } }
      const units = Object.fromEntries(
        Object.entries(command.units).filter(([, count]) => (count ?? 0) > 0),
      ) as Partial<Army>
      if (headcount(units) === 0) return { ok: false, error: { code: 'EMPTY_ARMY' } }
      const current = accrue(state, now)
      const missing = missingUnits(current.army, units)
      if (Object.keys(missing).length > 0) {
        return { ok: false, error: { code: 'NOT_ENOUGH_UNITS', missing } }
      }
      // Les renforts partent d'un autre lieu du joueur, et marchent jusqu'au bourg.
      const places = settlementsOf(state, command.playerId).filter(
        (place) => !sameHex(place.hex, tile),
      )
      const march = marchOf(
        places,
        tile,
        units.sapper ?? 0,
        state.seed,
        command.path,
        () => MAX_RAID_MARCH,
        isAfloat(units),
        ownedTiles(state),
      )
      if (!march) return { ok: false, error: { code: 'INVALID_PATH' } }
      const home = homeOf(state, command.playerId)
      const from = sameHex(march.origin, home) ? undefined : tileIdOf(march.origin)
      const stepMs = marchStepMs(units, march.path.length)
      return {
        ok: true,
        events: [
          {
            type: 'ExpeditionSent',
            data: {
              expeditionId: command.expeditionId,
              tileId: colony.tileId,
              ...(from ? { from } : {}),
              path: march.path.map(tileIdOf),
              stepMs,
              units,
              at: now,
              arrivesAt: now + stepMs * march.path.length,
              garrison: true,
            },
          },
        ],
      }
    }

    case 'RecallGarrison': {
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      const colony = state.colonies[command.colonyId]
      if (!colony) return { ok: false, error: { code: 'COLONY_NOT_FOUND' } }
      const units = colony.garrison ?? {}
      if (headcount(units) === 0) return { ok: false, error: { code: 'EMPTY_ARMY' } }
      return {
        ok: true,
        events: [
          {
            type: 'GarrisonRecalled',
            data: { colonyId: colony.colonyId, returnId: command.returnId, units, at: now },
          },
        ],
      }
    }

    case 'RecordUnification': {
      // Une annonce déjà reçue, ou d'une autre carte, ne produit rien.
      if (command.unificationId in state.settled || command.world !== state.world) {
        return { ok: true, events: [] }
      }
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      const { unificationId, site, kind, rank, stage, reach } = command
      return {
        ok: true,
        events: [
          {
            type: 'SiteUnified',
            data: {
              unificationId,
              site,
              kind,
              rank,
              ...(stage ? { stage } : {}),
              ...(reach ? { reach } : {}),
              at: now,
            },
          },
        ],
      }
    }

    case 'RecordGarrison': {
      const key = `${command.expeditionId}:garrison`
      if (key in state.settled) return { ok: true, events: [] }
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      const { expeditionId, site, units } = command
      return {
        ok: true,
        events: [{ type: 'GarrisonArrived', data: { expeditionId, site, units, at: now } }],
      }
    }

    case 'RecordRecall': {
      // Le rappel vaut pour une expédition comme pour un raid : tous deux marchent sur la carte.
      const marching =
        state.expeditions[command.expeditionId] ?? state.campaigns[command.expeditionId]
      if (!marching || marching.recalledAt !== undefined) return { ok: true, events: [] }
      const { expeditionId, returnsAt } = command
      return {
        ok: true,
        events: [{ type: 'ExpeditionRecalled', data: { expeditionId, returnsAt, at: now } }],
      }
    }

    case 'RelocateVillage': {
      // Un village déjà placé sur cette carte n'est pas déplacé une seconde fois.
      if (!state.founded || state.world >= command.world) return { ok: true, events: [] }
      const { world, seed, home } = command
      return {
        ok: true,
        events: [
          { type: 'VillageRelocated', data: { world, seed, ...(home ? { home } : {}), at: now } },
        ],
      }
    }

    case 'BuildImprovement': {
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      if (!state.civ || !state.home) return { ok: false, error: { code: 'CIV_ONLY' } }
      const { building, tileId } = command
      if (!isImprovement(building)) return { ok: false, error: { code: 'NOT_AN_IMPROVEMENT' } }
      const era = state.era ?? 0
      if (BUILDING_ERA[building] > era) {
        return { ok: false, error: { code: 'ERA_REQUIRED', era: BUILDING_ERA[building] } }
      }
      const reason = improvementError(
        building,
        tileId,
        state.home,
        state.seed,
        occupiedTiles(state),
        territoryOf(state),
      )
      if (reason) return { ok: false, error: { code: 'PLACEMENT_INVALID', reason } }
      const current = accrue(state, now)
      const cost = firstIsFree(state, building)
        ? {}
        : improvementCost(building, 1, copiesOf(state, building), traits(state).buildCost)
      const missing = missingFor(current.stock, cost)
      if (Object.keys(missing).length > 0) {
        return { ok: false, error: { code: 'INSUFFICIENT_RESOURCES', missing } }
      }
      return {
        ok: true,
        events: [
          {
            type: 'BuildingUpgraded',
            data: {
              building,
              toLevel: state.levels[building] + 1,
              cost,
              at: now,
              improvement: { tileId, level: 1 },
            },
          },
        ],
      }
    }

    case 'UpgradeImprovement': {
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      const improvement = state.improvements?.[command.tileId]
      if (!state.civ || !improvement) {
        return { ok: false, error: { code: 'IMPROVEMENT_NOT_FOUND' } }
      }
      const max = ERA_LEVEL_CAP[state.era ?? 0] ?? MAX_LEVEL
      if (improvement.level >= max) return { ok: false, error: { code: 'ERA_CAP', max } }
      const current = accrue(state, now)
      const cost = improvementCost(
        improvement.building,
        improvement.level + 1,
        copiesOf(state, improvement.building) - 1,
        traits(state).buildCost,
      )
      const missing = missingFor(current.stock, cost)
      if (Object.keys(missing).length > 0) {
        return { ok: false, error: { code: 'INSUFFICIENT_RESOURCES', missing } }
      }
      return {
        ok: true,
        events: [
          {
            type: 'BuildingUpgraded',
            data: {
              building: improvement.building,
              toLevel: state.levels[improvement.building] + 1,
              cost,
              at: now,
              improvement: { tileId: command.tileId, level: improvement.level + 1 },
            },
          },
        ],
      }
    }

    case 'AdvanceEra': {
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      if (!state.civ) return { ok: false, error: { code: 'CIV_ONLY' } }
      const next = (state.era ?? 0) + 1
      const price = ERA_COSTS[next]
      if (!price || next >= ERAS.length) return { ok: false, error: { code: 'LAST_ERA' } }
      const current = accrue(state, now)
      const lack = price.science - (current.science ?? 0)
      if (lack > 0)
        return { ok: false, error: { code: 'SCIENCE_REQUIRED', missing: Math.ceil(lack) } }
      const missing = missingFor(current.stock, price.cost)
      if (Object.keys(missing).length > 0) {
        return { ok: false, error: { code: 'INSUFFICIENT_RESOURCES', missing } }
      }
      return {
        ok: true,
        events: [
          {
            type: 'EraAdvanced',
            data: { era: next, science: price.science, cost: price.cost, at: now },
          },
        ],
      }
    }

    case 'BuildWonder': {
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      if (state.wonderAt) return { ok: false, error: { code: 'WONDER_BUILT' } }
      if (state.civ && (state.era ?? 0) < WONDER_ERA) {
        return { ok: false, error: { code: 'ERA_REQUIRED', era: WONDER_ERA } }
      }
      const lacking = state.civ
        ? []
        : WONDER_BUILDINGS.filter((b) => state.levels[b] < WONDER_LEVEL)
      if (lacking.length > 0) {
        return { ok: false, error: { code: 'WONDER_LOCKED', level: WONDER_LEVEL } }
      }
      const current = accrue(state, now)
      const cost = wonderCost(current)
      const missing = missingFor(current.stock, cost)
      if (Object.keys(missing).length > 0) {
        return { ok: false, error: { code: 'INSUFFICIENT_RESOURCES', missing } }
      }
      return { ok: true, events: [{ type: 'WonderBuilt', data: { cost, at: now } }] }
    }

    case 'SetRelations': {
      if (!state.founded) return { ok: true, events: [] }
      const trade = Math.max(0, Math.floor(command.trade))
      const perjuredUntil = command.perjuredUntil ?? null
      if ((state.trade ?? 0) === trade && (state.perjuredUntil ?? null) === perjuredUntil) {
        return { ok: true, events: [] }
      }
      return {
        ok: true,
        events: [{ type: 'RelationsChanged', data: { trade, perjuredUntil, at: now } }],
      }
    }

    case 'TakeDecision': {
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      if (!state.villageUnified) return { ok: false, error: { code: 'DECISION_LOCKED' } }
      const { decision } = command
      if (FEUDAL_DECISIONS.includes(decision) && !state.civ) {
        return { ok: false, error: { code: 'CIV_ONLY' } }
      }
      if (ONCE_DECISIONS.includes(decision) && state.decisions?.[decision] !== undefined) {
        return { ok: false, error: { code: 'DECISION_DONE' } }
      }
      const needed = DECISION_RANKS[decision] ?? 0
      if ((state.rank ?? 0) < needed) {
        return { ok: false, error: { code: 'TITLE_REQUIRED', rank: needed } }
      }
      const readyAt = decisionReadyAt(state, decision)
      if (readyAt > now) return { ok: false, error: { code: 'DECISION_COOLDOWN', readyAt } }
      const current = accrue(state, now)
      const offer = decisionOffer(current, decision, now)
      const missing = missingFor(current.stock, offer.cost)
      if (Object.keys(missing).length > 0) {
        return { ok: false, error: { code: 'INSUFFICIENT_RESOURCES', missing } }
      }
      const lacking = standingError(current, offer.prestige, offer.piety)
      if (lacking) return { ok: false, error: lacking }
      // Victoires des ères : le Grand Projet à la dernière ère, avec son Savoir ; la Sainte
      // Cité, avec assez de piété.
      if (decision === 'grand_project') {
        const last = ERAS.length - 1
        if ((current.era ?? 0) < last)
          return { ok: false, error: { code: 'ERA_REQUIRED', era: last } }
        const science = current.science ?? 0
        if (science < GRAND_PROJECT_SCIENCE) {
          return {
            ok: false,
            error: {
              code: 'SCIENCE_REQUIRED',
              missing: Math.ceil(GRAND_PROJECT_SCIENCE - science),
            },
          }
        }
      }
      if (decision === 'holy_city' && (current.piety ?? 0) < HOLY_CITY_PIETY) {
        return {
          ok: false,
          error: {
            code: 'NOT_ENOUGH_PIETY',
            missing: Math.ceil(HOLY_CITY_PIETY - (current.piety ?? 0)),
          },
        }
      }
      return {
        ok: true,
        events: [
          {
            type: 'DecisionTaken',
            data: {
              decision,
              ...offer,
              ...(decision === 'feast' ? { until: now + FEAST_MS } : {}),
              at: now,
            },
          },
        ],
      }
    }

    case 'AdjustStanding': {
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      if (command.adjustmentId && command.adjustmentId in state.settled) {
        return { ok: true, events: [] }
      }
      if (!state.civ) return { ok: true, events: [] }
      const current = accrue(state, now)
      const prestige = Math.round(command.prestige ?? 0)
      const piety = Math.round(command.piety ?? 0)
      if (command.strict) {
        const lacking = standingError(current, prestige, piety)
        if (lacking) return { ok: false, error: lacking }
      }
      if (prestige === 0 && piety === 0) return { ok: true, events: [] }
      return {
        ok: true,
        events: [
          {
            type: 'StandingAdjusted',
            data: {
              ...(command.adjustmentId ? { adjustmentId: command.adjustmentId } : {}),
              prestige,
              piety,
              reason: command.reason,
              at: now,
            },
          },
        ],
      }
    }

    case 'DismissGovernor': {
      if (!state.civ) return { ok: false, error: { code: 'CIV_ONLY' } }
      const colony = state.colonies[command.colonyId]
      if (!colony?.borough || !colony.governor) {
        return { ok: false, error: { code: 'GOVERNOR_NOT_FOUND' } }
      }
      if (colony.revolt) return { ok: false, error: { code: 'IN_REVOLT' } }
      const lacking = standingError(state, -DISMISS_PRESTIGE)
      if (lacking) return { ok: false, error: lacking }
      return {
        ok: true,
        events: [
          {
            type: 'GovernorDismissed',
            data: {
              colonyId: colony.colonyId,
              governor: governorFor(`${colony.colonyId}:${now}`, now),
              at: now,
            },
          },
        ],
      }
    }

    case 'AppointCouncillor': {
      if (!state.civ) return { ok: false, error: { code: 'CIV_ONLY' } }
      if (!COUNCIL_SEATS.includes(command.seat))
        return { ok: false, error: { code: 'INVALID_CHOICE' } }
      if (command.colonyId) {
        const colony = state.colonies[command.colonyId]
        if (!colony?.borough || !colony.governor) {
          return { ok: false, error: { code: 'GOVERNOR_NOT_FOUND' } }
        }
        if (colony.revolt) return { ok: false, error: { code: 'IN_REVOLT' } }
      }
      return {
        ok: true,
        events: [
          {
            type: 'CouncillorAppointed',
            data: { seat: command.seat, colonyId: command.colonyId, at: now },
          },
        ],
      }
    }

    case 'QuellRevolt': {
      const colony = state.colonies[command.colonyId]
      if (!colony) return { ok: false, error: { code: 'COLONY_NOT_FOUND' } }
      if (!colony.revolt) return { ok: false, error: { code: 'NO_REVOLT' } }
      const units = positiveUnits(command.units)
      if (headcount(units) === 0) return { ok: false, error: { code: 'EMPTY_ARMY' } }
      if ((units.settler ?? 0) > 0) return { ok: false, error: { code: 'SETTLER_RESERVED' } }
      const current = accrue(state, now)
      const missing = missingUnits(current.army, units)
      if (Object.keys(missing).length > 0) {
        return { ok: false, error: { code: 'NOT_ENOUGH_UNITS', missing } }
      }
      const rebels = { ...NO_ARMY, ...colony.revolt.rebels } as Army
      const outcome = fight(units, rebels, colony.levels.wall, current.stock, {
        plunder: false,
        attackFactor: traits(current).attack,
      })
      return {
        ok: true,
        events: [
          {
            type: 'RevoltFought',
            data: {
              colonyId: colony.colonyId,
              units,
              victory: outcome.victory,
              losses: outcome.attackerLosses,
              rebelLosses: outcome.defenderLosses,
              ...(outcome.victory
                ? { governor: { ...governorFor(`${colony.colonyId}:${now}`, now), loyalty: 50 } }
                : {}),
              at: now,
            },
          },
        ],
      }
    }

    case 'FeudalTick': {
      if (!state.founded || !state.civ || state.unplaced) return { ok: true, events: [] }
      const current = settleGovernors(accrue(state, now), now)
      const rolls = [...command.rolls]
      const roll = () => rolls.shift() ?? 1
      const events: VillageEvent[] = []
      // Les gouverneurs déloyaux peuvent faire sécession.
      for (const colony of governed(current)) {
        if ((colony.governor?.loyalty ?? 100) >= SECESSION_LOYALTY) continue
        if (roll() >= SECESSION_CHANCE) continue
        events.push({
          type: 'BoroughRevolted',
          data: {
            colonyId: colony.colonyId,
            rebels: addUnits({ ...NO_ARMY, ...(colony.garrison ?? {}) } as Army, REBEL_LEVY),
            at: now,
          },
        })
      }
      // Événement sans réponse : son choix par défaut s'applique.
      const card = current.card
      if (card && card.expiresAt <= now) {
        const definition = CARDS[card.kind]
        const choice = definition.fallback
        events.push({
          type: 'CardResolved',
          data: {
            cardId: card.cardId,
            kind: card.kind,
            choice,
            effect: definition.choices[choice]?.effect(cardContext(current, card.colonyId)) ?? {},
            ...(card.colonyId ? { colonyId: card.colonyId } : {}),
            at: now,
          },
        })
      } else if (!card && now - (current.lastCardAt ?? 0) >= CARD_GAP_MS && roll() < CARD_CHANCE) {
        const boroughs = governed(current)
        const kinds = CARD_KINDS.filter(
          (kind) =>
            kind !== current.lastCardKind && (!('governor' in CARDS[kind]) || boroughs.length > 0),
        )
        const kind = kinds[Math.floor(roll() * kinds.length)]
        if (kind) {
          const colony =
            'governor' in CARDS[kind] ? boroughs[Math.floor(roll() * boroughs.length)] : undefined
          events.push({
            type: 'CardDrawn',
            data: {
              cardId: command.cardId,
              kind,
              at: now,
              expiresAt: now + CARD_MS,
              ...(colony ? { colonyId: colony.colonyId } : {}),
            },
          })
        }
      }
      return { ok: true, events }
    }

    case 'SetTradeRoutes': {
      if (!state.founded || !state.civ) return { ok: true, events: [] }
      const routes = command.routes
      if (JSON.stringify(routes) === JSON.stringify(state.routes ?? [])) {
        return { ok: true, events: [] }
      }
      return { ok: true, events: [{ type: 'TradeRoutesChanged', data: { routes, at: now } }] }
    }

    case 'ResolveCard': {
      const card = state.card
      if (!card || card.cardId !== command.cardId) {
        return { ok: false, error: { code: 'CARD_NOT_FOUND' } }
      }
      const definition: { choices: { effect: (c: CardContext) => CardEffect }[] } = CARDS[card.kind]
      const option = definition.choices[command.choice]
      if (!option) return { ok: false, error: { code: 'INVALID_CHOICE' } }
      const current = settleGovernors(accrue(state, now), now)
      const effect = option.effect(cardContext(current, card.colonyId))
      if (!cardAffordable(current.stock, effect)) {
        const missing = missingFor(
          current.stock,
          Object.fromEntries(
            Object.entries(effect.stock ?? {}).map(([r, n]) => [r, Math.max(0, -(n ?? 0))]),
          ),
        )
        return { ok: false, error: { code: 'INSUFFICIENT_RESOURCES', missing } }
      }
      return {
        ok: true,
        events: [
          {
            type: 'CardResolved',
            data: {
              cardId: card.cardId,
              kind: card.kind,
              choice: command.choice,
              effect,
              ...(card.colonyId ? { colonyId: card.colonyId } : {}),
              at: now,
            },
          },
        ],
      }
    }

    case 'CedeBorough': {
      const borough = Object.values(state.colonies).find(
        (c) => c.tileId === command.site && c.borough,
      )
      if (!borough) return { ok: false, error: { code: 'COLONY_NOT_FOUND' } }
      return {
        ok: true,
        events: [
          {
            type: 'ColonyLost',
            data: {
              colonyId: borough.colonyId,
              site: command.site,
              to: command.to,
              ...(state.civ ? { rank: rankAfterLoss(state, borough.colonyId, false) } : {}),
              at: now,
            },
          },
        ],
      }
    }

    case 'ReceiveBorough': {
      if (command.cessionId in state.colonies) return { ok: true, events: [] }
      return {
        ok: true,
        events: [
          {
            type: 'ColonyConquered',
            data: {
              colonyId: command.cessionId,
              name: command.name,
              tileId: command.site,
              garrison: {},
              at: now,
            },
          },
        ],
      }
    }

    case 'JoinWorld': {
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      if (!state.unplaced) return { ok: false, error: { code: 'ALREADY_PLACED' } }
      return {
        ok: true,
        events: [{ type: 'VillageJoined', data: { home: command.home, at: now } }],
      }
    }

    case 'SendSettler': {
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      if (state.unplaced) return { ok: false, error: { code: 'NOT_PLACED' } }
      // Règles des ères : les colonies s'ouvrent avec le titre de vicomte.
      if (state.civ && (state.rank ?? 0) < COLONY_RANK) {
        return { ok: false, error: { code: 'TITLE_REQUIRED', rank: COLONY_RANK } }
      }
      const tile = hexOf(command.tileId)
      // Une colonie s'élève sur la terre ferme, jamais en mer.
      if (!tile || !isClaimable(tile, state.seed) || terrainOf(tile, state.seed) === 'water') {
        return { ok: false, error: { code: 'TILE_NOT_CLAIMABLE' } }
      }
      const home = homeOf(state, command.playerId)
      if (
        sameHex(tile, home) ||
        Object.values(state.colonies).some((colony) => colony.tileId === command.tileId)
      ) {
        return { ok: false, error: { code: 'TILE_ALREADY_SETTLED' } }
      }
      const escort = positiveUnits({ ...command.units, settler: 0 })
      const units = { ...escort, settler: 1 }
      const current = accrue(state, now)
      if ((current.army.settler ?? 0) < 1) return { ok: false, error: { code: 'SETTLER_REQUIRED' } }
      const missingTroops = missingUnits(current.army, units)
      if (Object.keys(missingTroops).length > 0) {
        return { ok: false, error: { code: 'NOT_ENOUGH_UNITS', missing: missingTroops } }
      }
      const sappers = escort.sapper ?? 0
      const needed = SAPPERS_REQUIRED[terrainOf(tile, state.seed)] ?? 0
      if (sappers < needed) return { ok: false, error: { code: 'SAPPERS_REQUIRED', count: needed } }
      const base = colonyCost(plannedColonies(state), traits(state).colonyCost)
      const cost = command.withGold ? topUpWithGold(current.stock, base).cost : base
      const missing = missingFor(current.stock, cost)
      if (Object.keys(missing).length > 0) {
        return { ok: false, error: { code: 'INSUFFICIENT_RESOURCES', missing } }
      }
      // Le colon part de n'importe quel lieu du joueur, et traverse la carte s'il le faut.
      const march = marchOf(
        settlementsOf(state, command.playerId),
        tile,
        sappers,
        state.seed,
        command.path,
        () => MAX_RAID_MARCH,
        isAfloat(units),
        ownedTiles(state),
      )
      if (!march) return { ok: false, error: { code: 'INVALID_PATH' } }
      const from = sameHex(march.origin, home) ? undefined : tileIdOf(march.origin)
      const stepMs = marchStepMs(units, march.path.length)
      return {
        ok: true,
        events: [
          {
            type: 'ExpeditionSent',
            data: {
              expeditionId: command.expeditionId,
              tileId: command.tileId,
              ...(from ? { from } : {}),
              path: march.path.map(tileIdOf),
              stepMs,
              units,
              at: now,
              arrivesAt: now + stepMs * march.path.length,
              settle: { colonyId: command.colonyId, name: command.name.trim(), cost },
            },
          },
        ],
      }
    }

    case 'RecordSettlement': {
      const key = `${command.expeditionId}:settle`
      if (key in state.settled) return { ok: true, events: [] }
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      const { expeditionId, tileId } = command
      if (command.outcome === 'failed') {
        return {
          ok: true,
          events: [
            {
              type: 'SettlementFailed',
              data: { expeditionId, tileId, refund: command.cost, at: now },
            },
          ],
        }
      }
      return {
        ok: true,
        events: [
          {
            type: 'ColonyFounded',
            data: {
              colonyId: command.colonyId,
              name: command.name,
              tileId,
              cost: {},
              at: now,
              expeditionId,
              garrison: positiveUnits(command.garrison),
            },
          },
        ],
      }
    }

    case 'UpdateTile': {
      // Une annonce d'une carte précédente ne concerne plus le village.
      if ((command.world ?? 0) !== state.world) return { ok: true, events: [] }
      // Une annonce plus ancienne que celle déjà reçue pour la case est ignorée.
      if (command.seq <= (state.territory[command.tileId]?.seq ?? 0)) {
        return { ok: true, events: [] }
      }
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      const { type: _type, world: _world, ...data } = command
      return { ok: true, events: [{ type: 'TileUpdated', data: { ...data, at: now } }] }
    }

    case 'RecordTerritoryReport': {
      if (command.reportId in state.settled) return { ok: true, events: [] }
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      const { type: _type, ...data } = command
      return { ok: true, events: [{ type: 'TerritoryReported', data: { ...data, at: now } }] }
    }

    case 'ReturnUnits': {
      if (command.returnId in state.settled) return { ok: true, events: [] }
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      const { returnId, units } = command
      return { ok: true, events: [{ type: 'UnitsReturned', data: { returnId, units, at: now } }] }
    }

    case 'RecordEquipment': {
      // Une réponse déjà enregistrée, ou étrangère au village, ne produit rien.
      const order = state.equipping[command.batchId]
      if (!order) return { ok: true, events: [] }
      if (command.outcome === 'refused') {
        const missing = command.missing ?? order.count
        return {
          ok: true,
          events: [
            { type: 'EquipmentRefused', data: { batchId: order.batchId, missing, at: now } },
          ],
        }
      }
      // Acheté en or, le lot équipé rejoint l'armée sur-le-champ ; son coût est déjà payé.
      if (order.instant) {
        return {
          ok: true,
          events: [
            {
              type: 'UnitsBought',
              data: {
                unit: order.unit,
                count: order.count,
                cost: {},
                at: now,
                batchId: order.batchId,
              },
            },
          ],
        }
      }
      // Équipé, le lot entre dans la file de la caserne ; son coût a déjà été payé.
      const current = accrue(state, now)
      const readyAt = readyAtFor(current, order.unit, order.count, now)
      return {
        ok: true,
        events: [
          {
            type: 'UnitsTrainingStarted',
            data: {
              unit: order.unit,
              count: order.count,
              cost: {},
              readyAt,
              at: now,
              batchId: order.batchId,
            },
          },
        ],
      }
    }

    case 'LaunchRaid': {
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      if (state.unplaced) return { ok: false, error: { code: 'NOT_PLACED' } }
      if ((command.units.settler ?? 0) > 0) {
        return { ok: false, error: { code: 'SETTLER_RESERVED' } }
      }
      if (command.targetId === command.attackerId) {
        return { ok: false, error: { code: 'CANNOT_ATTACK_SELF' } }
      }
      if (command.targetName === null) return { ok: false, error: { code: 'TARGET_NOT_FOUND' } }
      const units = Object.fromEntries(
        Object.entries(command.units).filter(([, count]) => (count ?? 0) > 0),
      ) as Partial<Army>
      if (headcount(units) === 0) return { ok: false, error: { code: 'EMPTY_ARMY' } }
      const current = accrue(state, now)
      const missing = missingUnits(current.army, units)
      if (Object.keys(missing).length > 0) {
        return { ok: false, error: { code: 'NOT_ENOUGH_UNITS', missing } }
      }
      // L'armée marche jusqu'au village visé, case par case, puis refait le chemin au retour.
      const target = command.targetHome ?? coordinatesOf(command.targetId)
      const march = marchOf(
        settlementsOf(state, command.attackerId),
        target,
        units.sapper ?? 0,
        state.seed,
        command.path,
        () => MAX_RAID_MARCH,
        isAfloat(units),
        ownedTiles(state),
      )
      if (!march) return { ok: false, error: { code: 'INVALID_PATH' } }
      const home = homeOf(state, command.attackerId)
      const from = sameHex(march.origin, home) ? undefined : tileIdOf(march.origin)
      const stepMs = marchStepMs(units, march.path.length)
      const travel = stepMs * march.path.length
      return {
        ok: true,
        events: [
          {
            type: 'RaidLaunched',
            data: {
              raidId: command.raidId,
              targetId: command.targetId,
              targetName: command.targetName,
              units,
              at: now,
              arrivesAt: now + travel,
              returnsAt: now + 2 * travel,
              path: march.path.map(tileIdOf),
              stepMs,
              ...(from ? { from } : {}),
              ...(command.site ? { site: command.site } : {}),
              ...(command.conquest ? { conquest: true as const } : {}),
            },
          },
        ],
      }
    }

    case 'DefendRaid': {
      // Une attaque déjà livrée ne produit rien. La cible a été vérifiée au départ de l'armée,
      // et un village n'est jamais supprimé : une cible inconnue révèle donc une anomalie.
      if (command.raidId in state.raids) return { ok: true, events: [] }
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      const lifestyle = effectsOf(command.attackerLifestyle)
      const assailant = {
        attack: command.attackerMight ?? lifestyle.attack,
        loot: command.attackerLoot ?? lifestyle.loot,
      }
      const guard =
        (1 + ALLY_DEFENSE_BONUS * (command.allies ?? 0)) *
        (state.castle ? CASTLE_DEFENSE : 1) *
        (state.civ ? eraMight(state.era ?? 0) : 1)
      const current = accrue(state, now)
      const battle0 = {
        raidId: command.raidId,
        attackerId: command.attackerId,
        attackerName: command.attackerName,
        attackers: command.units,
      }
      // Un village qui n'est plus sur la carte (conquis entre-temps) n'oppose rien, et n'a rien
      // à piller.
      if (state.unplaced && !command.site) {
        const none = { victory: true, attackerLosses: NO_ARMY, defenderLosses: NO_ARMY, loot: {} }
        return {
          ok: true,
          events: [{ type: 'RaidDefended', data: { ...battle0, ...none, at: now } }],
        }
      }
      // Conquête du village principal : toute l'armée le défend, derrière des défenses (milice
      // et rempart) décuplées ; rien n'est pillé. Vainqueur, l'attaquant en fait son bourg.
      if (command.conquest && !command.site) {
        const outcome = fight(command.units, current.army, state.levels.wall, current.stock, {
          fortify: VILLAGE_CONQUEST_FORTIFICATION,
          plunder: false,
          attackFactor: assailant.attack,
          defenseFactor: guard,
        })
        const events: VillageEvent[] = [
          { type: 'RaidDefended', data: { ...battle0, ...outcome, conquest: true, at: now } },
        ]
        if (outcome.victory && command.homeTile) {
          events.push({
            type: 'VillageConquered',
            data: {
              raidId: command.raidId,
              site: command.homeTile,
              to: command.attackerId,
              ...(state.villageUnified ? { unified: true as const } : {}),
              partial: true,
              ...(state.civ ? { rank: rankAfterLoss(state, null, true) } : {}),
              at: now,
            },
          })
          // Seule la capitale tombe : le vaincu garde ses bourgs, et les terres hors du
          // territoire de sa capitale.
        }
        return { ok: true, events }
      }
      // Un bourg se défend derrière son propre rempart, avec l'armée du joueur.
      const borough = command.site
        ? Object.values(state.colonies).find((c) => c.tileId === command.site && c.borough)
        : undefined
      const battle = {
        raidId: command.raidId,
        attackerId: command.attackerId,
        attackerName: command.attackerName,
        attackers: command.units,
      }
      if (command.conquest && command.site) {
        // Conquête : seule la garnison défend, deux fois plus fort, derrière un rempart qui
        // compte double ; rien n'est pillé. Un bourg déjà perdu n'oppose plus rien.
        const defenders = { ...NO_ARMY, ...(borough?.garrison ?? {}) } as Army
        const outcome = borough
          ? fight(command.units, defenders, borough.levels.wall * 2, current.stock, {
              attackFactor: assailant.attack,
              defenseFactor:
                CONQUEST_DEFENSE_FACTOR *
                guard *
                (borough.governor?.traits.includes('soldier') ? SOLDIER_DEFENSE : 1),
              plunder: false,
            })
          : { victory: true, attackerLosses: NO_ARMY, defenderLosses: NO_ARMY, loot: {} }
        const site = command.site
        const events: VillageEvent[] = [
          {
            type: 'RaidDefended',
            data: { ...battle, ...outcome, site, conquest: true, at: now },
          },
        ]
        if (borough && outcome.victory) {
          events.push({
            type: 'ColonyLost',
            data: {
              colonyId: borough.colonyId,
              site,
              to: command.attackerId,
              ...(state.civ ? { rank: rankAfterLoss(state, borough.colonyId, false) } : {}),
              at: now,
            },
          })
        }
        return { ok: true, events }
      }
      const wall = borough ? borough.levels.wall : state.levels.wall
      const outcome = fight(command.units, current.army, wall, current.stock, {
        attackFactor: assailant.attack,
        lootFactor: assailant.loot,
        defenseFactor: guard,
      })
      return {
        ok: true,
        events: [{ type: 'RaidDefended', data: { ...battle, ...outcome, at: now } }],
      }
    }

    case 'ReturnRaid': {
      // Un retour déjà enregistré ne produit rien.
      if (!(command.raidId in state.campaigns)) return { ok: true, events: [] }
      const { type: _type, conquered, ...data } = command
      if (!conquered) {
        return { ok: true, events: [{ type: 'RaidReturned', data: { ...data, at: now } }] }
      }
      // Bourg conquis : les survivants y restent en garnison, au lieu de rentrer.
      return {
        ok: true,
        events: [
          { type: 'RaidReturned', data: { ...data, survivors: {}, at: now } },
          {
            type: 'ColonyConquered',
            data: {
              colonyId: command.raidId,
              name: conquered.name,
              tileId: conquered.site,
              garrison: data.survivors,
              at: now,
            },
          },
          // Bourgs du village conquis : bâtiments rasés, sans garnison.
          ...(conquered.boroughs ?? []).map(
            (borough): VillageEvent => ({
              type: 'ColonyConquered',
              data: {
                colonyId: `${command.raidId}:${borough.site}`,
                name: borough.name,
                tileId: borough.site,
                garrison: {},
                at: now,
              },
            }),
          ),
        ],
      }
    }

    case 'DepositResources': {
      if (command.transferId in state.transfers) return { ok: true, events: [] }
      // Un versement ne peut être refusé que si le village n'existe pas : le demandeur ne verse
      // qu'à des villages dont il a déjà prélevé des ressources, ce cas révèle donc une anomalie.
      if (!state.founded) return { ok: false, error: { code: 'NOT_FOUNDED' } }
      return {
        ok: true,
        events: [
          {
            type: 'ResourcesDeposited',
            data: { transferId: command.transferId, resources: command.resources, at: now },
          },
        ],
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Vue : l'état présenté au joueur à un instant donné
// ---------------------------------------------------------------------------

export interface VillageView {
  /** Carte du village : son numéro et sa graine, dont l'interface déduit le terrain. */
  world: number
  seed: MapSeed
  /** Case du village ; null pour un village plus ancien, placé d'après son identifiant. */
  home: Hex | null
  /** Vrai tant que le joueur n'a pas rejoint la carte courante : son village n'y est pas. */
  unplaced: boolean
  /** Bâtiments posés sur la carte : leur case, et leur bonus de production (une part). */
  placements: Partial<Record<Building, string>>
  bonuses: Partial<Record<Building, number>>
  /** Vrai dans une partie : chaque bâtiment se pose sur une case à sa construction. */
  placesBuildings: boolean
  /** Mode de vie du seigneur, choisi à l'entrée dans la partie ; null dans l'ancienne partie. */
  lifestyle: Lifestyle | null
  /** Règles Civ : ère, Savoir, aménagements et territoire constructible ; null sinon. */
  civ: CivView | null
  /** Village conquis par un autre joueur : à replacer en rejoignant la carte. */
  ousted: boolean
  name: string
  stock: Stock
  levels: Levels
  ratesPerMinute: Stock
  /** Coût de la prochaine amélioration de chaque bâtiment ; null au niveau maximal. */
  nextCosts: Record<Building, Partial<Stock> | null>
  /** Unités présentes au village. */
  army: Army
  /** Lots en cours d'entraînement, avec l'instant où chacun rejoint l'armée. */
  training: TrainingBatch[]
  /** Durée d'entraînement d'une unité de chaque sorte, au niveau actuel de la caserne. */
  trainingMs: Record<Unit, number>
  /** Facteur du prix en or de chaque sorte d'unité : il croît à chaque achat en or. */
  instantFactors: Record<Unit, number>
  /** Attaques en cours, de la plus ancienne à la plus récente. */
  campaigns: Campaign[]
  reports: RaidReport[]
  /** Lots d'élite qui attendent leurs objets forgés, du plus ancien au plus récent. */
  equipping: EquipmentOrder[]
  refusals: EquipmentRefusal[]
  /** Historique de la caserne, récents d'abord : les lots encore en file y sont aussi. */
  barracksLog: BarracksRecord[]
  style: VillageStyle
  /** Expéditions en route vers une case, de la plus ancienne à la plus récente. */
  expeditions: Expedition[]
  /** Cases tenues par le village, avec leur production. */
  tiles: { tileId: string; yield: Partial<Stock> }[]
  /** Colonies, de la plus ancienne à la plus récente. */
  colonies: ColonyView[]
  /** Coût de la prochaine colonie : il croît avec le nombre de colonies, sans limite. */
  nextColonyCost: Partial<Stock> | null
  /** Rang de noblesse : nombre de territoires unifiés (1 baron … 6 roi). */
  rank: number
  /** Merveille : son coût, et l'instant de son achèvement (null tant qu'elle ne l'est pas). */
  wonder: { cost: Partial<Stock>; level: number; builtAt: number | null }
  /** Décisions du village : lever l'impôt, lever le ban, grand festin. */
  decisions: VillageDecisionView[]
  /** Règles féodales : prestige, piété, gouverneurs, conseil, événement ; null sinon. */
  feudal: FeudalView | null
  /** Routes commerciales : chacune, l'or par minute, et l'or déjà gagné ; null sans règles des ères. */
  trade: { routes: TradeRoute[]; goldPerMinute: number; earned: number } | null
  /** Instant auquel la vue a été calculée. */
  asOf: number
}

/** Colonie présentée au joueur : niveaux, plafonds, prochains coûts et production. */
export interface ColonyView {
  colonyId: string
  name: string
  tileId: string
  levels: Record<ColonyBuilding, number>
  /** Niveau maximal actuel de chaque bâtiment, fixé par le village principal. */
  caps: Record<ColonyBuilding, number>
  /** Coût de la prochaine amélioration ; null au plafond. */
  nextCosts: Record<ColonyBuilding, Partial<Stock> | null>
  ratesPerMinute: Stock
  foundedAt: number
  /** Bourg : territoire unifié, attaquable, et doté d'un rempart. */
  borough: boolean
  /** Rempart du bourg : niveau, plafond et coût de la prochaine amélioration ; null sinon. */
  wall: { level: number; cap: number; nextCost: Partial<Stock> | null } | null
  /** Garnison du bourg : seule à le défendre contre une conquête. */
  garrison: Partial<Army>
}

/** Remise sur les bâtiments d'un bourg : mode de vie, et gouverneur bâtisseur. */
function colonyDiscount(state: VillageState, colony: Colony) {
  const builder = colony.governor?.traits.includes('builder') && !colony.revolt
  return traits(state).buildCost * (builder ? BUILDER_DISCOUNT : 1)
}

function colonyView(colony: Colony, mainLevels: Levels, discount = 1): ColonyView {
  const wallCap = colonyCap(mainLevels.wall)
  const wallLevel = colony.levels.wall ?? 0
  const levels = {} as Record<ColonyBuilding, number>
  const caps = {} as Record<ColonyBuilding, number>
  const nextCosts = {} as Record<ColonyBuilding, Partial<Stock> | null>
  for (const building of COLONY_BUILDINGS) {
    levels[building] = colony.levels[building]
    caps[building] = colonyCap(mainLevels[building])
    nextCosts[building] =
      levels[building] >= caps[building] ? null : upgradeCost(building, levels[building], discount)
  }
  return {
    colonyId: colony.colonyId,
    name: colony.name,
    tileId: colony.tileId,
    levels,
    caps,
    nextCosts,
    ratesPerMinute: productionPerMinute(colony.levels),
    foundedAt: colony.foundedAt,
    borough: colony.borough === true,
    garrison: colony.garrison ?? {},
    wall: colony.borough
      ? {
          level: wallLevel,
          cap: wallCap,
          nextCost: wallLevel >= wallCap ? null : upgradeCost('wall', wallLevel, discount),
        }
      : null,
  }
}

/** Gouverneur d'un bourg, tel que l'interface le présente. */
export interface GovernorView {
  colonyId: string
  colonyName: string
  tileId: string
  /** Absent : bourg en sécession. */
  governor: { name: string; traits: GovernorTrait[]; loyalty: number; target: number } | null
  /** Sécession en cours : les rebelles qui tiennent le bourg. */
  rebels: Partial<Army> | null
  seat: CouncilSeat | null
}

/** Règles féodales, telles que l'interface les présente. */
export interface FeudalView {
  prestige: number
  piety: number
  pietyPerHour: number
  ledger: LedgerEntry[]
  castle: boolean
  crowned: boolean
  reformed: boolean
  modifiers: Modifier[]
  governors: GovernorView[]
  council: Record<CouncilSeat, string | null>
  effects: CouncilEffects
  dismissCost: number
  /** Événement en attente : ses choix, chiffrés, et s'ils sont à la portée du stock. */
  card: {
    cardId: string
    kind: CardKind
    title: string
    text: string
    at: number
    expiresAt: number
    fallback: number
    choices: { label: string; effect: CardEffect; affordable: boolean }[]
  } | null
}

function feudalView(state: VillageState, now: number): FeudalView {
  const card = state.card
  const definition: CardDefinitionLike | null = card ? CARDS[card.kind] : null
  const context = card ? cardContext(state, card.colonyId) : null
  return {
    prestige: Math.round(state.prestige ?? 0),
    piety: Math.floor(state.piety ?? 0),
    pietyPerHour: pietyRate(state) * 60,
    ledger: state.ledger ?? [],
    castle: state.castle === true,
    crowned: state.crowned === true,
    reformed: state.reformed === true,
    modifiers: (state.modifiers ?? []).filter((m) => m.until > now),
    governors: Object.values(state.colonies)
      .filter((c) => c.borough)
      .sort((a, b) => a.foundedAt - b.foundedAt)
      .map((colony) => ({
        colonyId: colony.colonyId,
        colonyName: colony.name,
        tileId: colony.tileId,
        governor: colony.governor
          ? {
              name: colony.governor.name,
              traits: colony.governor.traits,
              loyalty: Math.round(loyaltyOf(state, colony, now)),
              target: loyaltyTarget(state, colony, now),
            }
          : null,
        rebels: colony.revolt?.rebels ?? null,
        seat: seatOf(state, colony.colonyId),
      })),
    council: Object.fromEntries(
      COUNCIL_SEATS.map((seat) => [seat, state.council?.[seat] ?? null]),
    ) as Record<CouncilSeat, string | null>,
    effects: councilOf(state),
    dismissCost: DISMISS_PRESTIGE,
    card:
      card && definition && context
        ? {
            cardId: card.cardId,
            kind: card.kind,
            title: definition.title,
            text: definition.text(context),
            at: card.at,
            expiresAt: card.expiresAt,
            fallback: definition.fallback,
            choices: definition.choices.map((choice) => {
              const effect = choice.effect(context)
              return {
                label: choice.label,
                effect,
                affordable: cardAffordable(state.stock, effect),
              }
            }),
          }
        : null,
  }
}

/** Forme commune des événements, pour les lire sans dépendre de leur sorte. */
interface CardDefinitionLike {
  title: string
  text: (c: CardContext) => string
  fallback: number
  choices: { label: string; effect: (c: CardContext) => CardEffect }[]
}

/** Règles Civ, telles que l'interface les présente. */
export interface CivView {
  era: number
  science: number
  sciencePerMinute: number
  /** Passage à l'ère suivante ; null à la dernière. */
  nextEra: { era: number; science: number; cost: Partial<Stock> } | null
  /** Niveau maximal d'un bâtiment à l'ère atteinte. */
  levelCap: number
  /** Aménagements, par case : leur production, leur prochain coût (null au plafond). */
  improvements: {
    tileId: string
    building: Building
    level: number
    active: boolean
    output: number
    nextCost: Partial<Stock> | null
  }[]
  /** Coût d'un nouvel aménagement de chaque sorte (null : pas encore débloqué). */
  buildCosts: Partial<Record<Building, Partial<Stock> | null>>
  /** Cases où le joueur peut bâtir. */
  territory: string[]
  /** On ne bâtit que sur ses cases contrôlées (unifiées, ou gardées par une troupe). */
  heldOnly: boolean
  /** Ressources spéciales exploitées. */
  specials: Special[]
  /** Majoration de la production par les ressources de luxe. */
  luxuryBonus: number
  /** Victoires des ères : Grand Projet achevé, Sainte Cité fondée (instants, ou null). */
  projectAt: number | null
  holyCityAt: number | null
}

function civView(state: VillageState): CivView {
  const era = state.era ?? 0
  const cap = ERA_LEVEL_CAP[era] ?? MAX_LEVEL
  const active = new Map(activeImprovements(state).map((a) => [a.tileId, a.output.amount]))
  const discount = traits(state).buildCost
  const next = ERA_COSTS[era + 1]
  return {
    era,
    science: state.science ?? 0,
    sciencePerMinute: scienceRate(state),
    nextEra: next ? { era: era + 1, science: next.science, cost: next.cost } : null,
    levelCap: cap,
    improvements: Object.entries(state.improvements ?? {}).map(([tileId, improvement]) => ({
      tileId,
      ...improvement,
      active: active.has(tileId),
      output: active.get(tileId) ?? 0,
      nextCost:
        improvement.level >= cap
          ? null
          : improvementCost(
              improvement.building,
              improvement.level + 1,
              copiesOf(state, improvement.building) - 1,
              discount,
            ),
    })),
    buildCosts: Object.fromEntries(
      IMPROVEMENTS.map((building) => [
        building,
        BUILDING_ERA[building] > era
          ? null
          : firstIsFree(state, building)
            ? {}
            : improvementCost(building, 1, copiesOf(state, building), discount),
      ]),
    ),
    territory: [...territoryOf(state)],
    heldOnly: state.heldOnly === true,
    specials: [...exploitedSpecials(state)],
    luxuryBonus: luxuryFactor(state) - 1,
    projectAt: state.projectAt ?? null,
    holyCityAt: state.holyCityAt ?? null,
  }
}

export function toView(state: VillageState, now: number): VillageView {
  const current = accrue(state, now)
  const nextCosts = {} as Record<Building, Partial<Stock> | null>
  for (const building of BUILDINGS) {
    const level = current.levels[building]
    nextCosts[building] =
      level >= MAX_LEVEL ? null : upgradeCost(building, level, traits(current).buildCost)
  }
  return {
    name: current.name,
    lifestyle: current.lifestyle ?? null,
    civ: current.civ ? civView(current) : null,
    home: current.home,
    unplaced: current.unplaced === true,
    placements: current.placements ?? {},
    bonuses: Object.fromEntries(
      Object.entries(current.placements ?? {}).flatMap(([building, tileId]) => {
        const hex = tileId ? hexOf(tileId) : null
        return hex ? [[building, buildingBonus(building as Building, hex, current.seed)]] : []
      }),
    ),
    placesBuildings: placesBuildings(current.seed),
    ousted: current.ousted === true,
    world: current.world,
    seed: current.seed,
    stock: current.stock,
    levels: current.levels,
    // Pendant un grand festin, la production affichée est celle du festin.
    ratesPerMinute: feastRates(current, now),
    nextCosts,
    army: current.army,
    // Chaque lot porte l'or qui le termine : celui de son propre temps restant.
    training: current.training.map((batch, i) => ({
      ...batch,
      gold: goldFor(
        current,
        batch.unit,
        batch.readyAt - Math.max(now, previousInFile(current.training, batch) ?? now),
      ),
    })),
    instantFactors: Object.fromEntries(
      UNITS.map((unit) => [unit, instantFactor(current.instantUses?.[unit] ?? 0)]),
    ) as Record<Unit, number>,
    trainingMs: Object.fromEntries(
      UNITS.map((unit) => [
        unit,
        unitTrainingMs(unit, current.levels.barracks, traits(current).training),
      ]),
    ) as Record<Unit, number>,
    campaigns: Object.values(current.campaigns).sort((a, b) => a.at - b.at),
    // Les revendications de cases libres, d'avant cette règle, ne sont plus montrées.
    reports: current.reports.filter(
      (r) => !(r.tileId && !r.opponentId && !r.settle && r.outcome === 'victory'),
    ),
    equipping: Object.values(current.equipping).sort((a, b) => a.at - b.at),
    refusals: current.refusals,
    barracksLog: current.barracksLog ?? [],
    style: current.style,
    expeditions: Object.values(current.expeditions).sort((a, b) => a.at - b.at),
    tiles: Object.entries(current.territory)
      .filter(([, tile]) => tile.held)
      .map(([tileId, tile]) => ({ tileId, yield: tile.yield })),
    colonies: Object.values(current.colonies)
      .sort((a, b) => a.foundedAt - b.foundedAt)
      .map((colony) => colonyView(colony, current.levels, colonyDiscount(current, colony))),
    nextColonyCost: colonyCost(plannedColonies(current), traits(current).colonyCost),
    rank: current.rank ?? 0,
    wonder: {
      cost: wonderCost(current),
      level: WONDER_LEVEL,
      builtAt: current.wonderAt ?? null,
    },
    decisions: VILLAGE_DECISIONS.filter((id) => current.civ || !FEUDAL_DECISIONS.includes(id)).map(
      (id) => ({
        id,
        unlocked:
          current.villageUnified === true && (current.rank ?? 0) >= (DECISION_RANKS[id] ?? 0),
        rank: DECISION_RANKS[id] ?? 0,
        readyAt: decisionReadyAt(current, id),
        ...decisionOffer(current, id, now),
        ...(ONCE_DECISIONS.includes(id) && current.decisions?.[id] !== undefined
          ? { done: true }
          : {}),
        ...(id === 'feast' && current.feast && current.feast.until > now
          ? { activeUntil: current.feast.until }
          : {}),
      }),
    ),
    feudal: current.civ ? feudalView(settleGovernors(current, now), now) : null,
    trade: current.civ
      ? {
          routes: current.routes ?? [],
          goldPerMinute: tradeGold(current),
          earned: Math.floor(current.tradeEarned ?? 0),
        }
      : null,
    asOf: now,
  }
}

/**
 * Stock extrapolé à partir d'une vue, à un instant ultérieur.
 * Utilisé par l'interface pour faire évoluer l'affichage sans interroger le serveur.
 */
export function stockAt(view: VillageView, at: number): Stock {
  const minutes = Math.max(0, at - view.asOf) / 60_000
  const stock = { ...view.stock }
  for (const resource of RESOURCES) stock[resource] += view.ratesPerMinute[resource] * minutes
  return stock
}

/**
 * Armée extrapolée à partir d'une vue, à un instant ultérieur : les lots dont l'entraînement
 * est terminé y sont ajoutés. Utilisé par l'interface, comme stockAt.
 */
export function armyAt(view: VillageView, at: number): Army {
  let army = view.army
  for (const batch of view.training) {
    if (batch.readyAt <= at) army = addUnits(army, { [batch.unit]: batch.count })
  }
  return army
}
