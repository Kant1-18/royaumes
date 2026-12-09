/**
 * Entrée publique « partagée » du module Classement : utilisable par le serveur
 * comme par l'interface.
 */

/** Ligne du classement, telle qu'elle est présentée aux joueurs. */
export interface RankingEntry {
  rank: number
  playerId: string
  /** Nom du village du joueur. */
  label: string
  /** Score sur la carte courante : la somme pondérée des totaux ci-dessous (RANKING_WEIGHTS). */
  score: number
  /** Rang de noblesse : 0 sans titre, 1 baron … 11 empereur. */
  nobility: number
  /** Terres tenues sur la carte courante. */
  tiles: number
  /** Colonies et bourgs sur la carte courante. */
  colonies: number
  /** Améliorations de bâtiments depuis le tirage de la carte. */
  upgrades: number
  /** Raids victorieux depuis le tirage de la carte. */
  raidsWon: number
}

/**
 * Points de chaque élément du score : un titre de noblesse pèse le plus, puis chaque colonie,
 * chaque raid gagné et chaque terre tenue ; les bâtiments améliorés départagent.
 */
export const RANKING_WEIGHTS = {
  nobility: 1000,
  colonies: 300,
  raidsWon: 60,
  tiles: 40,
  upgrades: 5,
} as const

/** Classement renvoyé par l'API. */
export interface Ranking {
  /**
   * Position du journal jusqu'à laquelle le classement est à jour. L'interface la compare
   * à la position des événements annoncés par le canal du classement.
   */
  position: number
  entries: RankingEntry[]
}

/** Nombre de joueurs présentés par le classement. */
export const RANKING_SIZE = 20

/** Nom du canal temps réel du classement, qui ne correspond à aucun flux du journal. */
export const RANKING_CHANNEL = 'ranking'
