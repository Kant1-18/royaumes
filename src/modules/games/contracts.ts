/**
 * Entrée publique « partagée » du module Parties : les sièges des joueurs, et les clés
 * qualifiées par la partie. Utilisable par le serveur comme par l'interface.
 *
 * Dans une partie, un joueur est désigné par son siège, « partie~compte ». Les modules du jeu
 * (Village, Territoire, Carte, Marché, Forge, Classement, Succès) reçoivent ce siège comme
 * identifiant de joueur : leurs données sont ainsi séparées d'une partie à l'autre. De même,
 * une case est rangée sous « partie~case ». L'ancienne partie, archivée, garde les identifiants
 * nus : son siège est le compte lui-même.
 */
import { z } from 'zod'

/** Identifiant de l'ancienne partie, archivée en lecture seule. */
export const ARCHIVE_GAME = 'archive'

/** Séparateur entre la partie et l'identifiant qu'elle qualifie. */
const SEP = '~'

/** Clé qualifiée par la partie : identifiant nu pour l'archive. */
export const qualify = (game: string, id: string) =>
  game === ARCHIVE_GAME ? id : `${game}${SEP}${id}`

/** Partie d'une clé qualifiée (siège, case). */
export const gameOf = (key: string) => {
  const at = key.indexOf(SEP)
  return at < 0 ? ARCHIVE_GAME : key.slice(0, at)
}

/** Identifiant nu d'une clé qualifiée. */
export const unqualify = (key: string) => {
  const at = key.indexOf(SEP)
  return at < 0 ? key : key.slice(at + 1)
}

/** Siège d'un compte dans une partie. */
export const seatOf = (game: string, userId: string) => qualify(game, userId)

/** Vrai si la clé appartient à la partie. */
export const inGame = (game: string, key: string) => gameOf(key) === game

/** Nom du cookie qui retient la partie ouverte par le joueur. */
export const GAME_COOKIE = 'royaumes-partie'

/** Façons de gagner une partie, à la manière de Civilization. */
export const VICTORIES = [
  'domination',
  'hegemony',
  'empire',
  'prosperity',
  'alliance',
  'prestige',
] as const
export type Victory = (typeof VICTORIES)[number]

/** Victoires actives par défaut. */
export const DEFAULT_VICTORIES: Victory[] = ['domination', 'empire', 'alliance', 'prestige']

/** Modes de vie, à la manière de CK3 : choisis à l'entrée dans la partie (voir le Village). */
export { LIFESTYLES, type Lifestyle } from '@/modules/realm/contracts'

import { LIFESTYLES, type Lifestyle } from '@/modules/realm/contracts'

/** Corps attendu pour créer une partie. */
export const CreateGameInput = z.object({
  name: z.string().trim().min(2).max(40),
  maxPlayers: z.number().int().min(2).max(16),
  durationDays: z.number().int().min(1).max(60),
  victories: z.array(z.enum(VICTORIES)).min(1),
  villageName: z.string().trim().min(2).max(30),
  lifestyle: z.enum(LIFESTYLES),
})
export type CreateGameInput = z.infer<typeof CreateGameInput>

/** Corps attendu pour rejoindre une partie. */
export const JoinGameInput = z.object({
  villageName: z.string().trim().min(2).max(30),
  lifestyle: z.enum(LIFESTYLES),
})
export type JoinGameInput = z.infer<typeof JoinGameInput>

/** État d'une partie : ouverte aux nouveaux joueurs, en cours, ou terminée. */
export type GameStatus = 'open' | 'running' | 'ended'

/** Partie telle que le salon la présente. */
export interface GameView {
  id: string
  name: string
  status: GameStatus
  players: number
  maxPlayers: number
  createdAt: number
  endsAt: number
  victories: Victory[]
  /** Siège du joueur qui regarde, s'il joue dans cette partie. */
  mine: boolean
  /** Issue d'une partie terminée : la victoire, et les vainqueurs (noms de village). */
  outcome: { victory: Victory | 'time'; winners: string[] } | null
  /** Graine de la carte. */
  seed: number
}

/** Siège d'un joueur, tel que le jeu le connaît. */
export interface SeatView {
  gameId: string
  seatId: string
  villageName: string
  lifestyle: Lifestyle | null
}

/** Durée pendant laquelle une partie accepte de nouveaux joueurs : sa paix de départ. */
export const OPEN_MS = 48 * 3_600_000

/** Présentation de chaque mode de vie, et de ses bonus. */
export const LIFESTYLE_TEXTS: Record<Lifestyle, { name: string; bonus: string }> = {
  martial: {
    name: 'Martial',
    bonus: '+15 % d’attaque, entraînement 20 % plus rapide, levée du ban moins chère',
  },
  stewardship: {
    name: 'Intendance',
    bonus: '+15 % de production, bâtiments 15 % moins chers, impôt royal majoré',
  },
  diplomacy: {
    name: 'Diplomatie',
    bonus: 'Deux traités de plus, rupture moins pénalisée, cadeaux aux autres seigneurs',
  },
  intrigue: {
    name: 'Intrigue',
    bonus: 'Garnisons ennemies dévoilées, raids qui pillent 25 % de plus',
  },
  learning: {
    name: 'Érudition',
    bonus: 'Délais des décisions réduits de 30 %, colonies 20 % moins chères',
  },
}

/** Présentation de chaque victoire. */
export const VICTORY_TEXTS: Record<Victory, { name: string; rule: string }> = {
  domination: {
    name: 'Domination',
    rule: 'Tenir toutes les autres capitales, ou en faire des vassales.',
  },
  hegemony: { name: 'Hégémonie', rule: 'Tenir la moitié des terres de la carte pendant 24 h.' },
  empire: { name: 'Empire', rule: 'Être Empereur (capitale et dix colonies unifiées) 24 h.' },
  prosperity: { name: 'Prospérité', rule: 'Achever une Merveille.' },
  alliance: {
    name: 'Alliance',
    rule: 'Une alliance totale tient les trois quarts des capitales : ses membres gagnent.',
  },
  prestige: { name: 'Prestige', rule: 'Au terme de la partie, le meilleur score l’emporte.' },
}
