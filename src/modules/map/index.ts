/**
 * Entrée publique « serveur » du module Carte.
 * Avec contracts.ts et ui.tsx, c'est le seul fichier du module qui peut être
 * importé depuis l'extérieur.
 */
import type { Db } from '@/platform/db/client'
import type { ProjectionRunner } from '@/platform/projection/projection'
import { createMapApi } from './api'
import { ONLINE_TTL_MS } from './contracts'
import { createDrizzleMapReader } from './infrastructure/drizzle-map-reader'
import { createMapPersonalData } from './personal-data'

export interface MapModuleDeps {
  /** Base de données, dans laquelle le module tient ses tables. */
  db: Db
  /** Moteur des projections de la plateforme. */
  projections: ProjectionRunner
  /** Horloge de référence ; l'heure réelle par défaut. */
  clock?: () => number
}

/** Fabrique du module : assemble l'adaptateur, l'API et la tâche quotidienne. */
export function createMapModule({ db, projections, clock = () => Date.now() }: MapModuleDeps) {
  const reader = createDrizzleMapReader(db, projections)
  return {
    api: createMapApi(reader, clock),
    // Les signaux trop anciens sont supprimés : la table ne garde que les joueurs connectés.
    dailyTask: async () => ({ removed: await reader.removeStale(clock() - ONLINE_TTL_MS) }),
    personalData: createMapPersonalData(db, projections),
    /** Indique si un village occupe une case de la carte : le Territoire en a besoin. */
    villageOwner: (game: string, tileId: string) => reader.villageOwner(game, tileId),
    /** Villages et colonies de la carte : le Territoire en a besoin pour l'unification. */
    sites: (game: string) => reader.sites(game),
  }
}

export type { MapApi } from './api'
