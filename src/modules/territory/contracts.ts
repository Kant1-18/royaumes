/**
 * Entrée publique « partagée » du module Territoire : utilisable par le serveur
 * comme par l'interface. Elle ne contient que des types, des schémas de
 * validation et des fonctions pures, sans aucun code propre au serveur.
 */
import { z } from 'zod'
import { ArmyInput, SettlerMissionInput } from '@/modules/realm/contracts'

export type { TileError } from './domain/tile'

/** Préfixe commun aux noms des flux de toutes les cases. */
export const TILE_STREAM_PREFIX = 'tile-'

/** Nom du flux qui contient les événements d'une case. */
export const tileStream = (tileId: string) => `${TILE_STREAM_PREFIX}${tileId}`

/**
 * Canal temps réel du Territoire, commun à tous les joueurs : il annonce chaque changement
 * d'une case, sans ses données. La carte se relit alors.
 */
export const TERRITORY_CHANNEL = 'territory'

/** Sujets des messages adressés au Territoire. */
export const TERRITORY_TOPICS = {
  /** Arrivée d'une expédition sur une case : occupation, renfort ou assaut. */
  arrive: 'territory.arrive',
  /** Nouvelle carte : toutes les cases sont libérées, et leurs garnisons dissoutes. */
  reset: 'territory.reset',
  /** Départ d'une expédition qui marche case par case le long d'un chemin. */
  march: 'territory.march',
  /** Pas d'une marche : l'armée atteint la case suivante de son chemin. */
  step: 'territory.step',
  /** Issue d'un combat livré en chemin par un raid : il poursuit sa marche, ou s'arrête. */
  engaged: 'territory.engaged',
  /** Unification : une case du territoire est acquise pour de bon, sa garnison dissoute. */
  unifyTile: 'territory.unify-tile',
  /** Bourg conquis : ses terres et son titre passent au vainqueur. */
  conquest: 'territory.conquest',
  /** Terre d'un bourg conquis, qui change de maître. */
  transferTile: 'territory.transfer-tile',
} as const

/** Contenu du message de nouvelle carte, envoyé par le Village : son numéro et sa graine. */
export const WorldReset = z.object({
  world: z.number().int().positive(),
  seed: z.number().int(),
})
export type WorldReset = z.infer<typeof WorldReset>

/** Contenu du message d'arrivée d'une expédition, envoyé par le Village. */
export const ExpeditionArrival = z.object({
  expeditionId: z.string().min(1),
  playerId: z.string().min(1),
  playerName: z.string(),
  tileId: z.string().regex(/^\d{1,3}-\d{1,3}$/),
  units: ArmyInput,
  /** Carte sur laquelle l'expédition est partie : à l'arrivée sur une autre carte, elle s'efface. */
  world: z.number().int().nonnegative().optional(),
  /** Facteur d'attaque de l'armée (mode de vie de son joueur) ; 1 par défaut. */
  might: z.number().min(0.5).max(2).optional(),
  /** Case où les troupes rentrent : le village ou la colonie d'où elles sont parties. */
  returnTo: z
    .string()
    .regex(/^\d{1,3}-\d{1,3}$/)
    .optional(),
})
export type ExpeditionArrival = z.infer<typeof ExpeditionArrival>

/**
 * Départ d'une marche : l'expédition, son chemin (la case visée en dernier) et la durée de
 * chaque pas. Une case tenue par un autre joueur sur le chemin arrête la marche : l'armée
 * l'assaille. Le joueur peut rappeler son armée tant qu'elle marche.
 */
export const ExpeditionMarch = ExpeditionArrival.extend({
  path: z.array(z.string().regex(/^\d{1,3}-\d{1,3}$/)).min(1),
  stepMs: z.number().int().positive(),
  startedAt: z.number().int(),
  /** Raid contre un village : au bout du chemin, la bataille est livrée à ce village. */
  raid: z
    .object({
      defenderId: z.string().min(1),
      site: z.string().optional(),
      conquest: z.boolean().optional(),
    })
    .optional(),
  /** Renfort de la garnison d'un bourg du joueur, à la case visée. */
  garrison: z.boolean().optional(),
  /** Colon qui part fonder une colonie à la case visée. */
  settle: SettlerMissionInput.optional(),
})
export type ExpeditionMarch = z.infer<typeof ExpeditionMarch>

/** Pas d'une marche : l'indice, dans le chemin, de la case atteinte. */
export const MarchStep = z.object({ expeditionId: z.string().min(1), index: z.number().int() })
export type MarchStep = z.infer<typeof MarchStep>

/**
 * Issue du combat d'un raid sur une case de son chemin : ses survivants, qui poursuivent leur
 * marche, ou null si le raid s'arrête là (repoussé, ou arrêté par un village).
 */
export const MarchEngaged = z.object({
  expeditionId: z.string().min(1),
  tileId: z.string().min(1),
  survivors: z.record(z.string(), z.number().int().nonnegative()).nullable(),
})
export type MarchEngaged = z.infer<typeof MarchEngaged>

/** Unification d'une case, demandée par l'unification du territoire de son joueur. */
export const UnifyTile = z.object({
  tileId: z.string().min(1),
  playerId: z.string().min(1),
  unificationId: z.string().min(1),
  /** Case d'eau ou de montagne sans maître : le joueur, nommé ici, la revendique. */
  claimAs: z.string().optional(),
  /** Lieu (capitale ou bourg) auquel la case unifiée appartient. */
  site: z.string().optional(),
})
export type UnifyTile = z.infer<typeof UnifyTile>

/** Conquête d'un bourg, annoncée par le village vaincu : sa case, l'ancien et le nouveau maître. */
export const Conquest = z.object({
  conquestId: z.string().min(1),
  site: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  toName: z.string(),
  /** Village principal conquis : toutes les terres du vaincu passent au vainqueur. */
  village: z.boolean().optional(),
})
export type Conquest = z.infer<typeof Conquest>

/** Terre d'un bourg conquis, qui passe à son nouveau maître. */
export const TransferTile = z.object({
  tileId: z.string().min(1),
  transferId: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  toName: z.string(),
  /** Lieu conquis, auquel la case continue d'appartenir. */
  site: z.string().optional(),
})
export type TransferTile = z.infer<typeof TransferTile>

/** Case tenue par un joueur, telle que la carte la présente. */
export interface OwnedTile {
  tileId: string
  ownerId: string
  ownerName: string
  /** Nombre d'unités de la garnison. */
  garrison: number
  /** Case unifiée : acquise pour de bon, sans garnison. */
  unified: boolean
}

/** Titres de noblesse, du rang 1 (baron) au rang 6 (roi). */
export { rankOf, TITLES, type Title, titleOf } from './domain/nobility'

import type { Title as NobleTitle } from './domain/nobility'

/** Titre qui ouvre chaque décision du Territoire. */
export const DECISION_TITLES: Partial<Record<DecisionId, NobleTitle>> = { 'unify-realm': 'Roi' }

/**
 * Avancement de l'unification du territoire autour d'un lieu : les cases à tenir (toutes les
 * cases occupables à portée, hors villages, colonies et terres unifiées d'autres joueurs), et
 * celles qui manquent encore.
 */
export interface UnificationStatus {
  site: string
  kind: 'village' | 'colony'
  range: number
  required: number
  missing: string[]
  unified: boolean
  /** Le village principal doit être unifié avant les colonies. */
  villageFirst: boolean
  /** Règles des ères : étape d'unification du village (0, puis 1 : baron, 2 : vicomte). */
  stage?: number
  /** Nombre d'unifications du joueur sur la carte courante. */
  rank: number
}

/** Carte du territoire : les cases tenues, et la position de la projection. */
export interface TerritoryMap {
  position: number
  tiles: OwnedTile[]
  /** Armées en route dans la partie, de tous ses joueurs. */
  marches: MarchView[]
}

/** Armée en route, telle que tous les joueurs de la partie la voient. */
export interface MarchView {
  expeditionId: string
  playerId: string
  playerName: string
  /** Cases du chemin, la case visée en dernier. */
  path: string[]
  stepMs: number
  startedAt: number
  /** Dernière case atteinte ; -1 avant le premier pas. */
  index: number
  status: 'marching' | 'halted' | 'recalled'
  /** Effectif de l'armée. */
  units: number
  /** Composition de l'armée : pour son seigneur, et pour les espions (Intrigue) ; null sinon. */
  detail: Record<string, number> | null
  returnsAt: number | null
  raid: boolean
  settle: boolean
}

/** Garnison d'une case, détaillée pour son seul propriétaire. */
export interface TileDetail extends OwnedTile {
  units: Record<string, number> | null
}

/** Décisions du joueur sur son territoire, à la manière des grandes stratégies. */
export const DECISIONS = ['unify-realm', 'recall-garrisons'] as const
export type DecisionId = (typeof DECISIONS)[number]

/** Décision présentée au joueur : ouverte ou non, et ce qu'elle ferait maintenant. */
export interface DecisionView {
  id: DecisionId
  /** Vrai une fois le territoire du village principal unifié, et le titre requis atteint. */
  unlocked: boolean
  /** Titre requis, s'il y en a un. */
  title: NobleTitle | null
  /** Cases que la décision unifierait maintenant. */
  tiles: string[]
}
