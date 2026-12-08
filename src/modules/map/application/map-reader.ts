import type { WorldMap } from '../contracts'

/**
 * Port de la Carte, défini par la couche application : la lecture de la carte et
 * l'enregistrement des signaux de présence.
 */
export interface MapReader {
  /** Le village du joueur, puis ceux des joueurs connectés depuis l'instant since. */
  map(playerId: string, since: number): Promise<WorldMap>
  /** Enregistre un signal de présence du joueur, à l'instant at. */
  touch(playerId: string, at: number): Promise<void>
  /** Supprime les signaux antérieurs à l'instant before ; renvoie leur nombre. */
  removeStale(before: number): Promise<number>
}
