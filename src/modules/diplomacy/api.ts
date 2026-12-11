import { Hono } from 'hono'
import type { AppEnv } from '@/platform/http/types'
import { validateJson } from '@/platform/http/validate'
import type { CourtError } from './application/court-service'
import type { DiplomacyError, DiplomacyService } from './application/diplomacy-service'
import {
  DeclareWarInput,
  DemandTributeInput,
  ForgeClaimInput,
  ProposeTreatyInput,
  WAR_ACTIONS,
  type WarAction,
} from './contracts'

const COURT_STATUS: Record<CourtError, 403 | 404 | 409 | 422> = {
  NOT_FEUDAL: 409,
  SELF: 422,
  LORD_NOT_FOUND: 404,
  SITE_NOT_FOUND: 404,
  ALREADY: 409,
  NOT_ENOUGH_PRESTIGE: 422,
  CLAIM_REQUIRED: 409,
  PEACE_TREATY: 409,
  TRUCE: 409,
  WAR_NOT_FOUND: 404,
  NOT_ALLOWED: 403,
  SCORE_TOO_LOW: 409,
  TITLE_REQUIRED: 409,
  NOT_WEAKER: 409,
  DEMAND_NOT_READY: 409,
  DEMAND_NOT_FOUND: 404,
  TOO_WEAK: 409,
  TREATY_NOT_FOUND: 404,
}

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
  return (
    new Hono<AppEnv>()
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
      // Règles féodales : revendications, guerres, tributs exigés, révoltes.
      .post('/claims', validateJson(ForgeClaimInput), async (c) => {
        if (!service.court) return c.json({ error: { code: 'NOT_FEUDAL' as const } }, 409)
        const { target, site } = c.req.valid('json')
        const result = await service.court.forgeClaim(c.var.userId, target, site)
        if (!result.ok) return c.json({ error: result.error }, COURT_STATUS[result.error.code])
        return c.json({ view: await service.view(c.var.userId) }, 201)
      })
      .post('/wars', validateJson(DeclareWarInput), async (c) => {
        if (!service.court) return c.json({ error: { code: 'NOT_FEUDAL' as const } }, 409)
        const { target, goal, claimId } = c.req.valid('json')
        const result = await service.court.declare(c.var.userId, target, goal, claimId)
        if (!result.ok) return c.json({ error: result.error }, COURT_STATUS[result.error.code])
        return c.json({ view: await service.view(c.var.userId) }, 201)
      })
      .post('/wars/:id/:action', async (c) => {
        if (!service.court) return c.json({ error: { code: 'NOT_FEUDAL' as const } }, 409)
        const action = c.req.param('action')
        if (!(WAR_ACTIONS as readonly string[]).includes(action)) {
          return c.json({ error: { code: 'WAR_NOT_FOUND' as const } }, 404)
        }
        const result = await service.court.act(c.var.userId, c.req.param('id'), action as WarAction)
        if (!result.ok) return c.json({ error: result.error }, COURT_STATUS[result.error.code])
        return c.json({ view: await service.view(c.var.userId) })
      })
      .post('/demands', validateJson(DemandTributeInput), async (c) => {
        if (!service.court) return c.json({ error: { code: 'NOT_FEUDAL' as const } }, 409)
        const result = await service.court.demand(c.var.userId, c.req.valid('json').target)
        if (!result.ok) return c.json({ error: result.error }, COURT_STATUS[result.error.code])
        return c.json({ view: await service.view(c.var.userId) }, 201)
      })
      .post('/demands/:id/:answer', async (c) => {
        if (!service.court) return c.json({ error: { code: 'NOT_FEUDAL' as const } }, 409)
        const answer = c.req.param('answer')
        if (answer !== 'pay' && answer !== 'refuse') {
          return c.json({ error: { code: 'DEMAND_NOT_FOUND' as const } }, 404)
        }
        const result = await service.court.answerDemand(
          c.var.userId,
          c.req.param('id'),
          answer === 'pay',
        )
        if (!result.ok) return c.json({ error: result.error }, COURT_STATUS[result.error.code])
        return c.json({ view: await service.view(c.var.userId) })
      })
      .post('/:id/revolt', async (c) => {
        if (!service.court) return c.json({ error: { code: 'NOT_FEUDAL' as const } }, 409)
        const result = await service.court.revolt(c.var.userId, c.req.param('id'))
        if (!result.ok) return c.json({ error: result.error }, COURT_STATUS[result.error.code])
        return c.json({ view: await service.view(c.var.userId) })
      })
      .post('/:id/tribute', async (c) => {
        const result = await service.collect(c.var.userId, c.req.param('id'))
        if (!result.ok) return c.json({ error: result.error }, STATUS[result.error.code])
        return c.json({ view: await service.view(c.var.userId), paid: result.value })
      })
  )
}

export type DiplomacyApi = ReturnType<typeof createDiplomacyApi>
