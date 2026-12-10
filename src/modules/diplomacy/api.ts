import { Hono } from 'hono'
import type { AppEnv } from '@/platform/http/types'
import { validateJson } from '@/platform/http/validate'
import type { DiplomacyError, DiplomacyService } from './application/diplomacy-service'
import { ProposeTreatyInput } from './contracts'

const STATUS: Record<DiplomacyError, 403 | 404 | 409 | 422> = {
  SELF: 422,
  LORD_NOT_FOUND: 404,
  PERJURED: 409,
  LIMIT: 409,
  ALREADY: 409,
  TREATY_NOT_FOUND: 404,
  NOT_ALLOWED: 403,
  TRIBUTE_NOT_READY: 409,
}

/** Sous-application du module Diplomatie, montée sur /api/diplomacy, au siège du joueur. */
export function createDiplomacyApi(service: DiplomacyService) {
  return new Hono<AppEnv>()
    .get('/', async (c) => c.json({ view: await service.view(c.var.userId) }))
    .post('/', validateJson(ProposeTreatyInput), async (c) => {
      const result = await service.propose(c.var.userId, c.req.valid('json'))
      if (!result.ok) return c.json({ error: result.error }, STATUS[result.error.code])
      return c.json({ view: await service.view(c.var.userId) }, 201)
    })
    .post('/:id/accept', async (c) => {
      const result = await service.answer(c.var.userId, c.req.param('id'), true)
      if (!result.ok) return c.json({ error: result.error }, STATUS[result.error.code])
      return c.json({ view: await service.view(c.var.userId) })
    })
    .post('/:id/refuse', async (c) => {
      const result = await service.answer(c.var.userId, c.req.param('id'), false)
      if (!result.ok) return c.json({ error: result.error }, STATUS[result.error.code])
      return c.json({ view: await service.view(c.var.userId) })
    })
    .post('/:id/break', async (c) => {
      const result = await service.breakTreaty(c.var.userId, c.req.param('id'))
      if (!result.ok) return c.json({ error: result.error }, STATUS[result.error.code])
      return c.json({ view: await service.view(c.var.userId), perjury: result.value.perjury })
    })
    .post('/:id/tribute', async (c) => {
      const result = await service.collect(c.var.userId, c.req.param('id'))
      if (!result.ok) return c.json({ error: result.error }, STATUS[result.error.code])
      return c.json({ view: await service.view(c.var.userId), paid: result.value })
    })
}

export type DiplomacyApi = ReturnType<typeof createDiplomacyApi>
