/**
 * Entrée publique « partagée » du module Succès : utilisable par le serveur
 * comme par l'interface.
 */
export type { Metric } from './domain/catalog'
export { ACHIEVEMENTS } from './domain/catalog'

/** Succès tel qu'il est présenté au joueur, avec sa progression. */
export interface AchievementView {
  id: string
  label: string
  description: string
  glyph: string
  threshold: number
  /** Valeur actuelle du compteur, plafonnée au seuil. */
  progress: number
  /** Instant du déblocage ; null si le succès n'est pas encore débloqué. */
  unlockedAt: number | null
}

/** Succès renvoyés par l'API, avec la position du journal jusqu'à laquelle ils sont à jour. */
export interface AchievementList {
  position: number
  achievements: AchievementView[]
}

/** Nom du canal temps réel des succès, qui ne correspond à aucun flux du journal. */
export const ACHIEVEMENTS_CHANNEL = 'achievements'
