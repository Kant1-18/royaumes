/**
 * Entrée publique « serveur » du module Diplomatie.
 * Avec contracts.ts et ui.tsx, c'est le seul fichier du module qui peut être importé depuis
 * l'extérieur.
 */
import type { Db } from '@/platform/db/client'
import { createDiplomacyApi } from './api'
import { createDiplomacyService, type DiplomacyDeps } from './application/diplomacy-service'
import { createDrizzleCourtRepository } from './infrastructure/drizzle-court-repository'
import { createDrizzleTreatyRepository } from './infrastructure/drizzle-treaty-repository'
import { createDiplomacyPersonalData } from './personal-data'

export interface DiplomacyModuleDeps extends DiplomacyDeps {
  db: Db
}

/** Fabrique du module : le service des traités, son API, et les relations qu'il expose. */
export function createDiplomacyModule({ db, ...deps }: DiplomacyModuleDeps) {
  const service = createDiplomacyService(
    createDrizzleTreatyRepository(db),
    deps,
    createDrizzleCourtRepository(db),
  )
  return {
    api: createDiplomacyApi(service),
    service,
    relations: service.relations,
    personalData: createDiplomacyPersonalData(db),
  }
}

export type { DiplomacyApi } from './api'
export type { DiplomacyService } from './application/diplomacy-service'
