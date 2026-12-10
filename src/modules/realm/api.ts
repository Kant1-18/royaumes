import { Hono } from 'hono'
import type { AppEnv } from '@/platform/http/types'
import { validateJson } from '@/platform/http/validate'
import type { VillageService } from './application/village-service'
import {
  CustomizeVillageInput,
  type DomainError,
  FoundColonyInput,
  FoundVillageInput,
  HastenTrainingInput,
  LaunchRaidInput,
  ResetVoteInput,
  SendExpeditionInput,
  SendGarrisonInput,
  SendSettlerInput,
  TrainUnitsInput,
  UpgradeBuildingInput,
  UpgradeColonyInput,
  VILLAGE_DECISIONS,
  type VillageDecision,
} from './contracts'

/** Code HTTP associé à chaque erreur métier. */
const STATUS: Record<DomainError['code'], 404 | 409 | 422> = {
  NOT_FOUNDED: 404,
  ALREADY_FOUNDED: 409,
  MAX_LEVEL_REACHED: 409,
  INSUFFICIENT_RESOURCES: 422,
  BARRACKS_REQUIRED: 409,
  INVALID_COUNT: 422,
  BATCH_NOT_FOUND: 404,
  EMPTY_ARMY: 422,
  NOT_ENOUGH_UNITS: 422,
  CANNOT_ATTACK_SELF: 422,
  TARGET_NOT_FOUND: 404,
  INVALID_STYLE: 422,
  TILE_NOT_CLAIMABLE: 422,
  TILE_OUT_OF_RANGE: 422,
  INVALID_PATH: 422,
  SAPPERS_REQUIRED: 422,
  TILE_NOT_HELD: 422,
  TILE_ALREADY_SETTLED: 409,
  COLONY_NOT_FOUND: 404,
  COLONY_LEVEL_CAP: 409,
  NOT_PLACED: 409,
  ALREADY_PLACED: 409,
  SETTLER_REQUIRED: 422,
  SETTLER_RESERVED: 422,
  FLEET_REQUIRED: 422,
  DECISION_LOCKED: 409,
  DECISION_COOLDOWN: 409,
}

/**
 * Sous-application Hono du module Village, montée sur /api/realm.
 * Chaque route traduit une requête HTTP en appel au service, puis le résultat
 * en réponse HTTP. Aucune règle métier n'est écrite ici.
 */
export function createRealmApi(
  service: VillageService,
  dispatch?: () => Promise<unknown>,
  kick?: () => void,
) {
  // Distribution déclenchée par une consultation ou un départ d'armée : en arrière-plan quand
  // le serveur bat lui-même, sinon attendue avant de répondre.
  const nudge = async () => {
    if (kick) kick()
    else await dispatch?.()
  }
  return (
    new Hono<AppEnv>()
      // La consultation distribue d'abord la boîte d'envoi : les armées arrivées à destination
      // livrent bataille, et celles qui sont rentrées rejoignent leur village.
      .get('/village', async (c) => {
        await nudge()
        return c.json({ view: await service.getView(c.var.userId) })
      })

      // Carte courante du royaume : son numéro et sa graine, dont découle le terrain.
      .get('/world', async (c) => c.json(await service.currentWorld()))

      // Nouvelle carte : réservée aux administrateurs.
      .post('/world/reset', async (c) => {
        if (!c.var.isAdmin) {
          return c.json(
            { error: { code: 'FORBIDDEN', message: 'Réservé aux administrateurs' } },
            403,
          )
        }
        const result = await service.regenerateWorld()
        await dispatch?.()
        return c.json(result)
      })

      // Vote pour une nouvelle carte : le premier vote ouvre le scrutin, la majorité stricte
      // des joueurs fait tirer la carte.
      .get('/world/vote', async (c) => c.json(await service.resetVote(c.var.userId)))
      .post('/world/vote', validateJson(ResetVoteInput), async (c) => {
        const result = await service.voteReset(c.var.userId, c.req.valid('json').vote)
        if (!result) return c.json({ error: { code: 'NOT_FOUNDED' as const } }, 404)
        if (result.reset) await dispatch?.()
        return c.json(result)
      })

      // Décisions du village : impôt royal, levée du ban, grand festin.
      .post('/village/decisions/:decision', async (c) => {
        const decision = c.req.param('decision')
        if (!(VILLAGE_DECISIONS as readonly string[]).includes(decision)) {
          return c.json({ error: { code: 'INVALID_INPUT' as const } }, 404)
        }
        const result = await service.execute(c.var.userId, {
          type: 'TakeDecision',
          decision: decision as VillageDecision,
        })
        return result.ok
          ? c.json({ view: result.view })
          : c.json({ error: result.error }, STATUS[result.error.code])
      })

      // Rejoindre la partie en cours, après une nouvelle carte : le village y est placé.
      .post('/village/join', async (c) => {
        const result = await service.joinWorld(c.var.userId)
        return result.ok
          ? c.json({ view: result.view })
          : c.json({ error: result.error }, STATUS[result.error.code])
      })

      // Colon : il part fonder une colonie loin des terres du village.
      .post('/village/settlers', validateJson(SendSettlerInput), async (c) => {
        const { tileId, name, units, path, withGold } = c.req.valid('json')
        const result = await service.sendSettler(c.var.userId, tileId, name, units, path, withGold)
        if (result.ok) await nudge()
        return result.ok
          ? c.json({ view: result.view }, 201)
          : c.json({ error: result.error }, STATUS[result.error.code])
      })

      .post('/village', validateJson(FoundVillageInput), async (c) => {
        const result = await service.foundVillage(c.var.userId, c.req.valid('json').name)
        return result.ok
          ? c.json({ view: result.view }, 201)
          : c.json({ error: result.error }, STATUS[result.error.code])
      })

      .post('/village/upgrade', validateJson(UpgradeBuildingInput), async (c) => {
        const result = await service.execute(c.var.userId, {
          type: 'UpgradeBuilding',
          building: c.req.valid('json').building,
        })
        return result.ok
          ? c.json({ view: result.view })
          : c.json({ error: result.error }, STATUS[result.error.code])
      })

      // Termine en or un lot de la file : ses unités rejoignent l'armée sur-le-champ.
      .post('/village/training/hasten', validateJson(HastenTrainingInput), async (c) => {
        const result = await service.execute(c.var.userId, {
          type: 'HastenTraining',
          readyAt: c.req.valid('json').readyAt,
        })
        return result.ok
          ? c.json({ view: result.view })
          : c.json({ error: result.error }, STATUS[result.error.code])
      })

      .post('/village/train', validateJson(TrainUnitsInput), async (c) => {
        const { unit, count, instant } = c.req.valid('json')
        const result = await service.train(c.var.userId, unit, count, instant)
        if (!result.ok) return c.json({ error: result.error }, STATUS[result.error.code])
        // Un lot d'élite attend ses objets forgés : la distribution des messages porte la
        // demande à la Forge, puis sa réponse au Village, et la vue renvoyée en tient compte.
        if (!dispatch) return c.json({ view: result.view })
        await dispatch()
        return c.json({ view: (await service.getView(c.var.userId)) ?? result.view })
      })

      .post('/village/style', validateJson(CustomizeVillageInput), async (c) => {
        const result = await service.execute(c.var.userId, {
          type: 'CustomizeVillage',
          style: c.req.valid('json'),
        })
        return result.ok
          ? c.json({ view: result.view })
          : c.json({ error: result.error }, STATUS[result.error.code])
      })

      .post('/village/colonies', validateJson(FoundColonyInput), async (c) => {
        const { tileId, name, withGold } = c.req.valid('json')
        const result = await service.execute(c.var.userId, {
          type: 'FoundColony',
          colonyId: crypto.randomUUID(),
          tileId,
          name,
          ...(withGold ? { withGold } : {}),
        })
        return result.ok
          ? c.json({ view: result.view }, 201)
          : c.json({ error: result.error }, STATUS[result.error.code])
      })

      // Garnison d'un bourg : renforts envoyés sur la carte, ou rappel au village.
      .post('/village/colonies/:colonyId/garrison', validateJson(SendGarrisonInput), async (c) => {
        const { units, path } = c.req.valid('json')
        const colonyId = c.req.param('colonyId')
        const result = await service.sendGarrison(c.var.userId, colonyId, units, path)
        if (result.ok) await nudge()
        return result.ok
          ? c.json({ view: result.view }, 201)
          : c.json({ error: result.error }, STATUS[result.error.code])
      })
      .post('/village/colonies/:colonyId/garrison/recall', async (c) => {
        const result = await service.recallGarrison(c.var.userId, c.req.param('colonyId'))
        if (result.ok) await nudge()
        return result.ok
          ? c.json({ view: result.view })
          : c.json({ error: result.error }, STATUS[result.error.code])
      })

      .post('/village/colonies/:colonyId/upgrade', validateJson(UpgradeColonyInput), async (c) => {
        const result = await service.execute(c.var.userId, {
          type: 'UpgradeColony',
          colonyId: c.req.param('colonyId'),
          building: c.req.valid('json').building,
        })
        return result.ok
          ? c.json({ view: result.view })
          : c.json({ error: result.error }, STATUS[result.error.code])
      })

      .post('/village/expeditions', validateJson(SendExpeditionInput), async (c) => {
        const { tileId, units, path } = c.req.valid('json')
        const result = await service.sendExpedition(c.var.userId, tileId, units, path)
        if (result.ok) await nudge()
        return result.ok
          ? c.json({ view: result.view }, 201)
          : c.json({ error: result.error }, STATUS[result.error.code])
      })

      .post('/village/raids', validateJson(LaunchRaidInput), async (c) => {
        const { targetId, units, path, site, conquest } = c.req.valid('json')
        const result = await service.launchRaid(c.var.userId, targetId, units, path, site, conquest)
        if (result.ok) await nudge()
        return result.ok
          ? c.json({ view: result.view }, 201)
          : c.json({ error: result.error }, STATUS[result.error.code])
      })
  )
}

/** Type de la sous-application, utilisé par le client typé de l'interface. */
export type RealmApi = ReturnType<typeof createRealmApi>
