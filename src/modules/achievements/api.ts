import { Hono } from 'hono'
import type { AppEnv } from '@/platform/http/types'
import type { AchievementsReader } from './application/achievements-reader'

/** Sous-application Hono du module Succès, montée sur /api/achievements. */
export function createAchievementsApi(reader: AchievementsReader) {
  return new Hono<AppEnv>().get('/', async (c) => c.json(await reader.of(c.var.userId)))
}

/** Type de la sous-application, utilisé par le client typé de l'interface. */
export type AchievementsApi = ReturnType<typeof createAchievementsApi>
