/**
 * Entrée publique « partagée » du module Village : utilisable par le serveur
 * comme par l'interface. Elle ne contient que des types, des schémas de
 * validation et des fonctions pures, sans aucun code propre au serveur.
 */
import { z } from 'zod'
import { BUILDINGS, MAX_BATCH, type Stock, UNITS } from './domain/catalog'

export type { Army, Building, Resource, Stock, Unit } from './domain/catalog'
export {
  BUILDINGS,
  CATALOG,
  MAP_SIZE,
  MAX_BATCH,
  MAX_LEVEL,
  RESOURCES,
  UNIT_CATALOG,
  UNITS,
} from './domain/catalog'
export type {
  Campaign,
  DomainError,
  RaidOutcome,
  RaidReport,
  TrainingBatch,
  VillageView,
} from './domain/village'
export { armyAt, stockAt, trainingCost } from './domain/village'
export {
  attackOf,
  carryOf,
  coordinatesOf,
  defenseOf,
  distanceBetween,
  headcount,
  travelMs,
} from './domain/war'

/** Corps attendu pour fonder un village. */
export const FoundVillageInput = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Le nom doit comporter au moins 2 caractères')
    .max(30, 'Le nom doit comporter au plus 30 caractères'),
})

/** Corps attendu pour améliorer un bâtiment : un bâtiment du catalogue. */
export const UpgradeBuildingInput = z.object({
  building: z.enum(BUILDINGS),
})

/** Corps attendu pour entraîner des unités : une sorte d'unité et un nombre. */
export const TrainUnitsInput = z.object({
  unit: z.enum(UNITS),
  count: z.number().int().min(1).max(MAX_BATCH),
})

/** Effectif d'une sorte d'unités : un entier positif ou nul. */
const Headcount = z.number().int().min(0)

/** Armée : un effectif par sorte d'unités, aucune autre clé. */
export const ArmyInput = z
  .object({
    soldier: Headcount.optional(),
    archer: Headcount.optional(),
    knight: Headcount.optional(),
  })
  .strict()

/** Corps attendu pour attaquer un village : le joueur visé et l'armée envoyée. */
export const LaunchRaidInput = z.object({
  targetId: z.string().min(1),
  units: ArmyInput,
})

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
} as const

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

/** Effectif complet de chaque sorte d'unités, pour les pertes d'une bataille. */
const FullArmy = z.object({ soldier: Headcount, archer: Headcount, knight: Headcount })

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
})
export type RaidReturnRequest = z.infer<typeof RaidReturnRequest>
