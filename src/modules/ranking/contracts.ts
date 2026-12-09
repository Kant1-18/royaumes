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
  /** Rang de noblesse : 0 sans titre, 1 baron … 6 roi. */
  nobility: number
  /** Nombre d'améliorations de bâtiments du village. */
  upgrades: number
  /** Raids victorieux. */
  raidsWon: number
}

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
