/**
 * Entrée publique « partagée » du module Carte : utilisable par le serveur
 * comme par l'interface.
 */

import type { BannerColor, Emblem } from '@/modules/realm/contracts'

/** Village présenté sur la carte du royaume. */
export interface MapVillage {
  playerId: string
  name: string
  /** Position sur la carte, déduite de l'identifiant du joueur par le Village. */
  x: number
  y: number
  /** Somme des niveaux des bâtiments : une mesure de la taille du village. */
  levels: number
  /** Couleur de bannière et blason du village (clés des catalogues du Village). */
  banner: BannerColor
  emblem: Emblem
  /** Vrai si le joueur a envoyé un signal de présence récemment. */
  online: boolean
  /** Vrai pour le village du joueur qui consulte la carte. */
  me: boolean
  /** Rang de noblesse du joueur : 0 sans titre, 1 baron … 6 roi. */
  rank: number
}

/** Colonie présentée sur la carte, aux couleurs du village qui l'a fondée. */
export interface MapColony {
  tileId: string
  playerId: string
  name: string
  me: boolean
  /** Bourg : territoire unifié, attaquable par les autres joueurs. */
  borough: boolean
}

/** Carte renvoyée par l'API : tous les villages du royaume, attaquables même hors ligne. */
export interface WorldMap {
  villages: MapVillage[]
  colonies: MapColony[]
}

/** Intervalle entre deux signaux de présence envoyés par l'interface. */
export const PRESENCE_HEARTBEAT_MS = 30_000

/**
 * Délai au-delà duquel un joueur sans signal n'est plus considéré comme connecté. Il laisse
 * passer trois signaux manqués : un onglet en arrière-plan ralentit ses minuteries.
 */
export const ONLINE_TTL_MS = 120_000
