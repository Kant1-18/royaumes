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
        return c.json(await service.map(c.var.userId))
      })
      .get('/tiles/:id', async (c) => {
        return c.json({ tile: await service.detail(c.var.userId, c.req.param('id')) })
      })
      .post('/tiles/:id/recall', async (c) => {
        const result = await service.recall(c.var.userId, c.req.param('id'))
        if (result.ok) return c.json({ ok: true })
        const status = { NOT_FOUND: 404, NOT_OWNER: 403, UNIFIED: 409 } as const
        return c.json({ error: result.error }, status[result.error.code])
      })
      // Unification du territoire autour du village ou d'une colonie du joueur : avancement,
      // puis unification une fois toutes les cases tenues.
      .get('/unification/:site', async (c) => {
        const status = await service.unification(c.var.userId, c.req.param('site'))
        if (!status) return c.json({ error: { code: 'NOT_FOUND' } }, 404)
        return c.json({ unification: status })
      })
      .post('/unification/:site', async (c) => {
        const result = await service.unify(c.var.userId, c.req.param('site'))
        if (result.ok) return c.json({ rank: result.rank })
        return c.json({ error: result.error }, result.error.code === 'NOT_FOUND' ? 404 : 409)
      })
      // Décisions du joueur sur son territoire, ouvertes après l'unification de son village.
      .get('/decisions', async (c) => c.json({ decisions: await service.decisions(c.var.userId) }))
      .post('/decisions/unify-realm', async (c) => {
        const result = await service.unifyRealm(c.var.userId)
        if (result.ok) return c.json({ ok: true })
        return c.json({ error: result.error }, result.error.code === 'NOT_FOUND' ? 404 : 409)
      })
      .post('/decisions/recall-garrisons', async (c) => {
        const result = await service.recallGarrisons(c.var.userId)
        if (result.ok) return c.json({ ok: true })
        return c.json({ error: result.error }, 409)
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
