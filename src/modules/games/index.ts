/**
 * Entrée publique « serveur » du module Parties.
 * Avec contracts.ts et ui.tsx, c'est le seul fichier du module qui peut être importé depuis
 * l'extérieur.
 */
import type { Db } from '@/platform/db/client'
import { createGamesApi } from './api'
import { createGamesService, type GamesDeps } from './application/games-service'
import { createDrizzleGamesRepository } from './infrastructure/drizzle-games-repository'
import { createGamesPersonalData } from './personal-data'

export interface GamesModuleDeps extends GamesDeps {
  db: Db
}

/** Fabrique du module : le service des parties, et son API. */
export function createGamesModule({ db, ...deps }: GamesModuleDeps) {
  const service = createGamesService(createDrizzleGamesRepository(db), deps)
  return { api: createGamesApi(service), service, personalData: createGamesPersonalData(db) }
}

export type { GamesApi } from './api'
export type { GameRecord, GamesService } from './application/games-service'
export type { Standing } from './domain/victories'
