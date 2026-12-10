import type { WorldMap } from '../contracts'

/**
 * Port de la Carte, défini par la couche application : la lecture de la carte et
 * l'enregistrement des signaux de présence.
 */
export interface MapReader {
  /**
   * Tous les villages du royaume, connectés ou non : est connecté un joueur qui a envoyé
   * un signal de présence depuis l'instant since.
   */
  map(playerId: string, since: number): Promise<WorldMap>
  /** Vrai si le village d'un joueur occupe la case. */
  /** Joueur dont un village ou une colonie occupe la case ; null pour une case libre. */
  villageOwner(game: string, tileId: string): Promise<string | null>
  /** Tous les villages et colonies de la carte d'une partie, avec leur case. */
  sites(game: string): Promise<{ tileId: string; playerId: string; kind: 'village' | 'colony' }[]>
  /** Enregistre un signal de présence du joueur, à l'instant at. */
  touch(playerId: string, at: number): Promise<void>
  /** Supprime les signaux antérieurs à l'instant before ; renvoie leur nombre. */
  removeStale(before: number): Promise<number>
}
