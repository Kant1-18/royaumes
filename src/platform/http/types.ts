/**
 * Variables partagées par les routes de l'API, dans le contexte Hono.
 * Elles sont renseignées par l'intergiciel requireUser, une fois le joueur identifié.
 */
export interface AppEnv {
  Variables: {
    /** Joueur : son compte, ou, sur les routes d'une partie, son siège dans cette partie. */
    userId: string
    userName: string
    isAdmin: boolean
    /** Compte du joueur, conservé sur les routes d'une partie. */
    accountId?: string
    /** Partie ouverte, sur les routes d'une partie. */
    gameId?: string
  }
}
