/**
 * Entrée publique « partagée » du module Village : utilisable par le serveur
 * comme par l'interface. Elle ne contient que des types, des schémas de
 * validation et des fonctions pures, sans aucun code propre au serveur.
 */

import { z } from 'zod'
import {
  BANNER_COLORS,
  BUILDINGS,
  COLONY_BUILDINGS,
  EMBLEMS,
  MAX_BATCH,
  MOTTO_MAX,
  ROOF_COLORS,
  SEASONS,
  type Stock,
  UNITS,
  type Unit,
} from './domain/catalog'
import { COUNCIL_SEATS } from './domain/feudal'
import { MAX_MARCH, MAX_RAID_MARCH } from './domain/world'

export type {
  Army,
  BannerColor,
  Building,
  ColonyBuilding,
  Emblem,
  Equipment,
  Lifestyle,
  Resource,
  RoofColor,
  Season,
  Stock,
  Unit,
  VillageDecision,
  VillageStyle,
} from './domain/catalog'
export {
  BANNER_COLORS,
  BUILDINGS,
  CATALOG,
  COLONY_BUILDINGS,
  COLONY_LEVEL_RATIO,
  DECISION_COOLDOWN_MS,
  DEFAULT_STYLE,
  EMBLEMS,
  FEAST_BONUS,
  FEAST_MS,
  GRAND_PROJECT_COST,
  GRAND_PROJECT_SCIENCE,
  HOLY_CITY_PIETY,
  INSTANT_PRICE_GROWTH,
  LEVY_SOLDIERS_PER_LAND,
  LIFESTYLES,
  MAP_SIZE,
  MAP_SIZES,
  MAX_BATCH,
  MAX_LEVEL,
  type MapSizeName,
  MOTTO_MAX,
  RESOURCES,
  ROOF_COLORS,
  SAPPER_MAX_WALL_SHARE,
  SAPPERS_PER_WALL_LEVEL,
  SEASONS,
  SETTLE_CLEARANCE,
  TAX_GOLD_PER_LAND,
  UNIT_CATALOG,
  UNITS,
  VILLAGE_CONQUEST_FORTIFICATION,
  VILLAGE_DECISIONS,
  WARLORD_AURA,
  WARLORD_MAX,
  WONDER_BUILDINGS,
  WONDER_COST,
  WONDER_LEVEL,
} from './domain/catalog'
export * from './domain/civ'
export * from './domain/feudal'
export { effectsOf, LIFESTYLE_TEXTS, type LifestyleEffects } from './domain/lifestyle'
export * from './domain/resources'
export * from './domain/trade'
export type {
  BarracksRecord,
  Campaign,
  ColonyView,
  DomainError,
  EquipmentOrder,
  EquipmentRefusal,
  Expedition,
  FeudalView,
  GovernorView,
  RaidOutcome,
  RaidReport,
  TrainingBatch,
  VillageDecisionView,
  VillageView,
} from './domain/village'
export {
  armyAt,
  goldToHasten,
  stockAt,
  topUpWithGold,
  trainingCost,
} from './domain/village'
export {
  attackOf,
  carryOf,
  coordinatesOf,
  defenseOf,
  distanceBetween,
  fight,
  fleetOf,
  headcount,
  isAfloat,
  isShip,
  marchStepMs,
  NO_ARMY,
  shipsOf,
  travelBetweenMs,
  travelMs,
} from './domain/war'
export type { Hex, Settlement, Terrain } from './domain/world'
export {
  COLONY_RANGE,
  CONTINENT_SEED_BASE,
  CORE_RADIUS,
  canEnter,
  EXPEDITION_RANGE,
  expeditionOrigin,
  hexDistance,
  hexesWithin,
  hexOf,
  IMPASSABLE,
  isClaimable,
  isValidPath,
  MAX_MARCH,
  MAX_RAID_MARCH,
  mapSizeNameOf,
  mapSizeOf,
  neighbours,
  SAPPERS_REQUIRED,
  SEA_YIELD,
  seedForSize,
  shortestPath,
  TERRAIN_YIELD,
  TERRAINS,
  terrainOf,
  tileIdOf,
  UNIFIED_REACH,
  yieldOf,
} from './domain/world'

/** Corps attendu pour fonder un village. */
export const FoundVillageInput = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Le nom doit comporter au moins 2 caractères')
    .max(30, 'Le nom doit comporter au plus 30 caractères'),
})

/** Corps attendu pour améliorer un bâtiment : un bâtiment du catalogue. */
/** Corps attendu pour bâtir un aménagement (règles Civ) : sa sorte et sa case. */
export const BuildImprovementInput = z.object({
  building: z.enum(BUILDINGS),
  tileId: z.string().regex(/^\d{1,3}-\d{1,3}$/),
})

export const UpgradeBuildingInput = z.object({
  building: z.enum(BUILDINGS),
  /** Case où poser le bâtiment, à sa construction (dans une partie). */
  tileId: z
    .string()
    .regex(/^\d{1,3}-\d{1,3}$/)
    .optional(),
})

export {
  BUILD_RADIUS,
  buildingBonus,
  FAVOURITE_TERRAINS,
  PLACED_BUILDINGS,
  placementCandidates,
  placesBuildings,
} from './domain/capital'

/** Corps attendu pour entraîner des unités : une sorte d'unité et un nombre. */
export const TrainUnitsInput = z.object({
  unit: z.enum(UNITS),
  count: z.number().int().min(1).max(MAX_BATCH),
  /** Achat immédiat : l'or remplace le temps d'entraînement, pas les ressources. */
  instant: z.boolean().optional(),
})

/** Corps attendu pour terminer en or un lot : sa fin et son unité, qui le désignent. */
export const HastenTrainingInput = z.object({
  readyAt: z.number().int(),
  unit: z.enum(UNITS).optional(),
})

/** Effectif d'une sorte d'unités : un entier positif ou nul. */
const Headcount = z.number().int().min(0)

/** Schéma qui associe le même champ à chaque sorte d'unités. */
const perUnit = <T extends z.ZodType>(field: T) =>
  Object.fromEntries(UNITS.map((unit) => [unit, field])) as Record<Unit, T>

/** Armée : un effectif par sorte d'unités, aucune autre clé. */
export const ArmyInput = z.object(perUnit(Headcount.optional())).strict()

/** Corps attendu pour attaquer un village : le joueur visé et l'armée envoyée. */
export const LaunchRaidInput = z.object({
  targetId: z.string().min(1),
  units: ArmyInput,
  /** Chemin tracé jusqu'au village visé, case par case ; absent, le plus court est suivi. */
  path: z
    .array(z.string().regex(/^\d{1,3}-\d{1,3}$/))
    .min(1)
    .max(MAX_RAID_MARCH)
    .optional(),
  /** Bourg visé, par sa case ; absent pour le village principal. */
  site: z
    .string()
    .regex(/^\d{1,3}-\d{1,3}$/)
    .optional(),
  /** Conquête du bourg visé, et non pillage. */
  conquest: z.boolean().optional(),
})

/** Corps attendu pour envoyer des renforts à la garnison d'un bourg du joueur. */
export const SendGarrisonInput = z.object({
  units: ArmyInput,
  path: z
    .array(z.string().regex(/^\d{1,3}-\d{1,3}$/))
    .min(1)
    .max(MAX_RAID_MARCH)
    .optional(),
})

/** Corps attendu pour personnaliser l'apparence du village. */
export const CustomizeVillageInput = z.object({
  banner: z.enum(Object.keys(BANNER_COLORS) as [keyof typeof BANNER_COLORS]),
  roof: z.enum(Object.keys(ROOF_COLORS) as [keyof typeof ROOF_COLORS]),
  roof2: z.enum(Object.keys(ROOF_COLORS) as [keyof typeof ROOF_COLORS]).optional(),
  emblem: z.enum(Object.keys(EMBLEMS) as [keyof typeof EMBLEMS]),
  season: z.enum(SEASONS),
  motto: z.string().trim().max(MOTTO_MAX),
})

/** Corps attendu pour envoyer une expédition : la case visée et les troupes envoyées. */
export const SendExpeditionInput = z.object({
  tileId: z.string().regex(/^\d{1,3}-\d{1,3}$/),
  units: ArmyInput,
  /** Chemin tracé, case par case ; absent, le plus court chemin est suivi. */
  path: z
    .array(z.string().regex(/^\d{1,3}-\d{1,3}$/))
    .min(1)
    .max(MAX_MARCH)
    .optional(),
})

/** Corps attendu pour fonder une colonie sur une case tenue. */
export const FoundColonyInput = z.object({
  tileId: z.string().regex(/^\d{1,3}-\d{1,3}$/),
  name: FoundVillageInput.shape.name,
  /** L'or complète les ressources qui manquent. */
  withGold: z.boolean().optional(),
})

/** Corps attendu pour envoyer un colon fonder une colonie lointaine, avec son escorte. */
export const SendSettlerInput = z.object({
  tileId: z.string().regex(/^\d{1,3}-\d{1,3}$/),
  name: FoundVillageInput.shape.name,
  units: ArmyInput,
  path: z
    .array(z.string().regex(/^\d{1,3}-\d{1,3}$/))
    .min(1)
    .max(MAX_RAID_MARCH)
    .optional(),
  /** L'or complète les ressources qui manquent. */
  withGold: z.boolean().optional(),
})

/** Corps attendu pour voter pour une nouvelle carte (vote vrai), ou retirer son vote. */
export const ResetVoteInput = z.object({ vote: z.boolean() })

/** État du vote pour une nouvelle carte. */
export interface ResetVoteStatus {
  votes: number
  players: number
  /** Votes nécessaires : plus de la moitié des joueurs. */
  needed: number
  /** Vrai si le joueur a voté. */
  mine: boolean
  /** Vrai si ce vote vient de faire tirer une nouvelle carte. */
  reset?: boolean
}

/** Corps attendu pour améliorer un bâtiment de colonie. */
export const UpgradeColonyInput = z.object({
  // Le rempart ne se bâtit qu'au bourg : le domaine le refuse à une simple colonie.
  building: z.enum([...COLONY_BUILDINGS, 'wall']),
})

/** Règles féodales : un siège du conseil confié au gouverneur d'un bourg (null : vacant). */
export const AppointCouncillorInput = z.object({
  seat: z.enum(COUNCIL_SEATS),
  colonyId: z.string().min(1).max(200).nullable(),
})

/** Troupes envoyées mater la révolte d'un bourg. */
export const QuellRevoltInput = z.object({ units: ArmyInput })

/** Réponse à un événement : le rang du choix. */
export const ResolveCardInput = z.object({ choice: z.number().int().min(0).max(5) })

/** Préfixe commun aux noms des flux, et des canaux, de tous les villages. */
export const VILLAGE_CHANNEL_PREFIX = 'village-'

/**
 * Nom du canal temps réel du village d'un joueur.
 * Il est identique au nom du flux qui contient ses événements dans le journal :
 * écouter ce canal, c'est recevoir les événements de ce flux.
 */
export const villageChannel = (userId: string) => `${VILLAGE_CHANNEL_PREFIX}${userId}`

// ---------------------------------------------------------------------------
// Messages traités par le Village (TD9) : son langage publié pour les mouvements de ressources
// ---------------------------------------------------------------------------

/** Sujets des messages que le Village sait traiter. */
export const REALM_TOPICS = {
  /** Prélever des ressources dans un village ; le refus est possible. */
  withdraw: 'realm.withdraw',
  /** Verser des ressources à un village ; le versement ne peut pas être refusé. */
  deposit: 'realm.deposit',
  /** Arrivée d'une armée au village visé : la bataille y est livrée. */
  raid: 'realm.raid',
  /** Retour d'une armée à son village, avec ses survivants et son butin. */
  raidReturn: 'realm.raid-return',
  /** Réponse de la Forge au retrait des objets forgés qui équipent un lot d'élite. */
  equipmentResult: 'realm.equipment-result',
  /** Case gagnée ou perdue, annoncée par le Territoire. */
  tileUpdate: 'realm.tile-update',
  /** Rapport d'une bataille de territoire, envoyé à chaque camp. */
  territoryReport: 'realm.territory-report',
  /** Retour au village de troupes rappelées d'une case, ou qui n'ont pas pu l'atteindre. */
  unitsReturn: 'realm.units-return',
  /** Expédition rappelée par son joueur : l'armée fait demi-tour. */
  expeditionRecall: 'realm.expedition-recall',
  /** Territoire unifié autour du village ou d'une colonie : un titre de plus. */
  siteUnified: 'realm.site-unified',
  /** Renforts arrivés à la case d'un bourg du joueur : ils rejoignent sa garnison. */
  garrisonArrived: 'realm.garrison-arrived',
  /** Issue de l'installation d'un colon : colonie fondée, ou colon refoulé. */
  settlement: 'realm.settlement',
} as const

/** Préfixe des mouvements d'objets demandés à la Forge pour équiper des unités. */
const EQUIPMENT_TRANSFER_PREFIX = 'realm-equip'

/** Identifiant du retrait d'objets qui équipe un lot : il désigne le joueur et le lot. */
export const equipmentTransferId = (playerId: string, batchId: string) =>
  `${EQUIPMENT_TRANSFER_PREFIX}:${batchId}:${playerId}`

/** Joueur et lot désignés par un identifiant de retrait d'objets ; null s'il est étranger. */
export function parseEquipmentTransferId(transferId: string) {
  const [prefix, batchId, ...rest] = transferId.split(':')
  const playerId = rest.join(':')
  if (prefix !== EQUIPMENT_TRANSFER_PREFIX || !batchId || !playerId) return null
  return { playerId, batchId }
}

/** Réponse de la Forge à un retrait d'objets : la même forme que celle du Village. */
export const EquipmentResult = z.object({
  transferId: z.string().min(1),
  outcome: z.enum(['withdrawn', 'refused', 'deposited']),
  missing: z.record(z.string(), z.number()).optional(),
})

/** Quantité d'une ressource dans un mouvement : un entier strictement positif. */
const Amount = z.number().int().positive()

/** Quantités de ressources d'un mouvement : au moins une ressource, aucune autre clé. */
export const ResourceAmounts = z
  .object({
    wood: Amount.optional(),
    stone: Amount.optional(),
    gold: Amount.optional(),
    food: Amount.optional(),
    iron: Amount.optional(),
  })
  .strict()
  .refine((amounts) => Object.keys(amounts).length > 0, 'Au moins une ressource est attendue')

/** Contenu d'un message de prélèvement ou de versement. */
export const TransferRequest = z.object({
  /** Identifiant du mouvement, choisi par le demandeur : un doublon porte le même identifiant. */
  transferId: z.string().min(1),
  /** Joueur dont le village est concerné. */
  playerId: z.string().min(1),
  resources: ResourceAmounts,
  /** Sujet du message de réponse ; absent si le demandeur n'attend aucune réponse. */
  replyTo: z.string().min(1).optional(),
})
export type TransferRequest = z.infer<typeof TransferRequest>

/** Contenu du message de réponse envoyé par le Village au sujet indiqué par replyTo. */
export interface TransferResult {
  transferId: string
  outcome: 'withdrawn' | 'refused' | 'deposited'
  /** Quantités manquantes, en cas de refus. */
  missing?: Partial<Stock>
}

// ---------------------------------------------------------------------------
// Messages de guerre, échangés de village à village
// ---------------------------------------------------------------------------

/**
 * Effectif complet de chaque sorte d'unités, pour les pertes d'une bataille. Une sorte
 * absente vaut zéro : un message envoyé avant l'ajout d'une unité reste ainsi valide.
 */
const FullArmy = z.object(perUnit(Headcount.default(0)))

/** Quantités de ressources pillées : chaque ressource est facultative, et peut manquer. */
const Loot = z.object({
  wood: Headcount.optional(),
  stone: Headcount.optional(),
  gold: Headcount.optional(),
  food: Headcount.optional(),
  iron: Headcount.optional(),
})

/** Contenu du message d'arrivée d'une armée, remis au village visé. */
export const RaidRequest = z.object({
  raidId: z.string().min(1),
  attackerId: z.string().min(1),
  attackerName: z.string(),
  defenderId: z.string().min(1),
  units: ArmyInput,
  /** Durée du retour, le long du chemin suivi à l'aller ; à défaut, en ligne droite. */
  returnMs: z.number().int().positive().optional(),
  /** Bourg attaqué, par sa case ; absent pour le village principal. */
  site: z.string().optional(),
  /** Conquête du bourg : seule sa garnison le défend. */
  conquest: z.boolean().optional(),
})
export type RaidRequest = z.infer<typeof RaidRequest>

/** Contenu du message de retour d'une armée, remis au village qui l'a envoyée. */
export const RaidReturnRequest = z.object({
  raidId: z.string().min(1),
  attackerId: z.string().min(1),
  defenderId: z.string().min(1),
  defenderName: z.string(),
  outcome: z.enum(['victory', 'defeat']),
  survivors: ArmyInput,
  attackerLosses: FullArmy,
  defenderLosses: FullArmy,
  loot: Loot,
  /** Bourg conquis : il rejoint le village de l'attaquant, gardé par les survivants. */
  conquered: z
    .object({
      site: z.string().min(1),
      name: z.string(),
      /** Bourgs du village principal conquis, qui passent eux aussi au vainqueur. */
      boroughs: z.array(z.object({ site: z.string().min(1), name: z.string() })).optional(),
    })
    .optional(),
})
export type RaidReturnRequest = z.infer<typeof RaidReturnRequest>

// ---------------------------------------------------------------------------
// Messages du Territoire, adressés au Village
// ---------------------------------------------------------------------------

/** Annonce d'une case gagnée (held) ou perdue, avec son numéro d'ordre. */
export const TileUpdateRequest = z.object({
  playerId: z.string().min(1),
  tileId: z.string().min(1),
  seq: z.number().int().positive(),
  held: z.boolean(),
  yield: Loot,
  /** Carte de l'annonce : le village ignore une annonce d'une carte précédente. */
  world: z.number().int().nonnegative().optional(),
  /** Terre unifiée, acquise pour de bon. */
  unified: z.boolean().optional(),
})
export type TileUpdateRequest = z.infer<typeof TileUpdateRequest>

/** Rapport d'une bataille de territoire, pour l'un des deux camps. */
export const TerritoryReportRequest = z.object({
  playerId: z.string().min(1),
  reportId: z.string().min(1),
  expeditionId: z.string().min(1).nullable(),
  tileId: z.string().min(1),
  role: z.enum(['attack', 'defense']),
  opponentId: z.string(),
  opponentName: z.string(),
  outcome: z.enum(['victory', 'defeat']),
  losses: FullArmy,
  enemyLosses: FullArmy,
  /** Combat livré en chemin par un raid vainqueur, qui poursuit sa marche. */
  continues: z.boolean().optional(),
})
export type TerritoryReportRequest = z.infer<typeof TerritoryReportRequest>

/** Troupes qui rentrent au village. */
export const UnitsReturnRequest = z.object({
  playerId: z.string().min(1),
  returnId: z.string().min(1),
  units: ArmyInput,
})
export type UnitsReturnRequest = z.infer<typeof UnitsReturnRequest>

/** Demi-tour d'une expédition rappelée, et l'instant où elle sera rentrée. */
export const ExpeditionRecallRequest = z.object({
  playerId: z.string().min(1),
  expeditionId: z.string().min(1),
  returnsAt: z.number().int(),
})
export type ExpeditionRecallRequest = z.infer<typeof ExpeditionRecallRequest>

/**
 * Unification annoncée par le Territoire : le lieu (village ou colonie, par sa case), le rang
 * de noblesse atteint, et la carte sur laquelle elle a eu lieu.
 */
export const SiteUnifiedRequest = z.object({
  playerId: z.string().min(1),
  unificationId: z.string().min(1),
  site: z.string().min(1),
  kind: z.enum(['village', 'colony']),
  rank: z.number().int().positive(),
  world: z.number().int().nonnegative(),
  /** Règles des ères : étape d'unification du village, et rayon qu'elle unifie. */
  stage: z.number().int().positive().optional(),
  reach: z.number().int().positive().optional(),
})
export type SiteUnifiedRequest = z.infer<typeof SiteUnifiedRequest>

/** Renforts arrivés à la case d'un bourg, remis par le Territoire au village du joueur. */
export const GarrisonArrivedRequest = z.object({
  playerId: z.string().min(1),
  expeditionId: z.string().min(1),
  site: z.string().min(1),
  units: ArmyInput,
})
export type GarrisonArrivedRequest = z.infer<typeof GarrisonArrivedRequest>

/** Quantités de ressources d'un coût : chaque ressource est facultative. */
const CostAmounts = Loot

/** Issue de l'installation d'un colon, annoncée par le Territoire au village du joueur. */
export const SettlementRequest = z.object({
  playerId: z.string().min(1),
  expeditionId: z.string().min(1),
  tileId: z.string().min(1),
  outcome: z.enum(['founded', 'failed']),
  colonyId: z.string().min(1),
  name: z.string(),
  /** Escorte du colon, qui devient la garnison de la colonie. */
  garrison: ArmyInput,
  /** Coût de la colonie, rendu en cas d'échec. */
  cost: CostAmounts,
})
export type SettlementRequest = z.infer<typeof SettlementRequest>

/** Colonie qu'un colon part fonder : transmise au Territoire avec sa marche. */
export const SettlerMissionInput = z.object({
  colonyId: z.string().min(1),
  name: z.string(),
  cost: CostAmounts,
})
