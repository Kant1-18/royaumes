import { Hono } from 'hono'
import type { AppEnv } from '@/platform/http/types'
import type { TerritoryService } from './application/territory-service'

/**
 * Sous-application Hono du module Territoire, montée sur /api/territory : la carte des cases
 * tenues, le détail d'une case, le rappel de sa garnison, et le rappel d'une expédition en
 * marche. Les expéditions partent du Village, qui possède les troupes.
 */
export function createTerritoryApi(service: TerritoryService, dispatch?: () => Promise<unknown>) {
  return (
    new Hono<AppEnv>()
      .get('/', async (c) => {
        // Les expéditions arrivées à destination s'établissent avant la lecture de la carte.
        await dispatch?.()
        return c.json(await service.map())
      })
      .get('/tiles/:id', async (c) => {
        return c.json({ tile: await service.detail(c.var.userId, c.req.param('id')) })
      })
      .post('/tiles/:id/recall', async (c) => {
        const result = await service.recall(c.var.userId, c.req.param('id'))
        if (result.ok) return c.json({ ok: true })
        return c.json({ error: result.error }, result.error.code === 'NOT_FOUND' ? 404 : 403)
      })
      // Rappel d'une expédition en marche : l'armée fait demi-tour.
      .post('/marches/:id/recall', async (c) => {
        const result = await service.recallMarch(c.var.userId, c.req.param('id'))
        if (result.ok) return c.json({ returnsAt: result.returnsAt })
        return c.json({ error: result.error }, result.error.code === 'NOT_FOUND' ? 404 : 409)
      })
  )
}

/** Type de la sous-application, utilisé par le client typé de l'interface. */
export type TerritoryApi = ReturnType<typeof createTerritoryApi>
