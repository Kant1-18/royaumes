/**
 * Entrée publique « serveur » du module Succès.
 * Avec contracts.ts et ui.tsx, c'est le seul fichier du module qui peut être
 * importé depuis l'extérieur.
 */
import type { Db } from '@/platform/db/client'
import type { ProjectionRunner } from '@/platform/projection/projection'
import type { ChannelPolicy } from '@/platform/realtime/channel-policy'
import { createAchievementsApi } from './api'
import { ACHIEVEMENTS_CHANNEL } from './contracts'
import { achievementsProjection } from './infrastructure/achievements-projection'
import { createDrizzleAchievementsReader } from './infrastructure/drizzle-achievements-reader'
import { createAchievementsPersonalData } from './personal-data'

export interface AchievementsModuleDeps {
  /** Base de données, dans laquelle le module tient son modèle de lecture. */
  db: Db
  /** Moteur des projections de la plateforme. */
  projections: ProjectionRunner
}

/** Fabrique du module : assemble l'adaptateur de lecture, l'API et la règle du canal. */
export function createAchievementsModule({ db, projections }: AchievementsModuleDeps) {
  const reader = createDrizzleAchievementsReader(db, projections)

  // Canal des succès : un canal global et discret, comme celui du Classement. Il annonce
  // la position des événements qui peuvent débloquer un succès ; l'interface relit alors
  // les succès du joueur, sans recevoir le contenu des événements.
  const channelPolicy: ChannelPolicy = {
    prefix: ACHIEVEMENTS_CHANNEL,
    canSubscribe: (channel) => channel === ACHIEVEMENTS_CHANNEL,
    redact: true,
    global: { types: achievementsProjection.eventTypes },
  }

  return {
    api: createAchievementsApi(reader),
    channelPolicy,
    personalData: createAchievementsPersonalData(db, reader),
  }
}

export type { AchievementsApi } from './api'
