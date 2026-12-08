import type { AchievementList } from '../contracts'

/** Port de lecture des Succès, défini par la couche application. */
export interface AchievementsReader {
  /** Succès d'un joueur, avec leur progression, à jour au moment de l'appel. */
  of(playerId: string): Promise<AchievementList>
}
