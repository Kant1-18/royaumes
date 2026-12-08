import { Hono } from 'hono'
import type { AppEnv } from '@/platform/http/types'
import type { MapReader } from './application/map-reader'
import { ONLINE_TTL_MS } from './contracts'

/**
 * Sous-application Hono du module Carte, montée sur /api/map : la lecture de la carte, et
 * le signal de présence que l'interface envoie tant qu'une page du jeu est ouverte.
 */
export function createMapApi(reader: MapReader, clock: () => number) {
  return new Hono<AppEnv>()
    .get('/', async (c) => c.json(await reader.map(c.var.userId, clock() - ONLINE_TTL_MS)))
    .post('/presence', async (c) => {
      await reader.touch(c.var.userId, clock())
      return c.body(null, 204)
    })
}

/** Type de la sous-application, utilisé par le client typé de l'interface. */
export type MapApi = ReturnType<typeof createMapApi>
