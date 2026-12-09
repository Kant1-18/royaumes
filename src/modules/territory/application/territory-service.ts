import {
  type Army,
  coordinatesOf,
  type ExpeditionRecallRequest,
  fight,
  hexOf,
  NO_ARMY,
  type RaidRequest,
  REALM_TOPICS,
  type TerritoryReportRequest,
  type TileUpdateRequest,
  travelBetweenMs,
  type UnitsReturnRequest,
  yieldOf,
} from '@/modules/realm/contracts'
import { withOptimisticRetry } from '@/platform/event-store/retry'
import type { NewMessage } from '@/platform/outbox/outbox'
import {
  type ExpeditionArrival,
  type ExpeditionMarch,
  type MarchEngaged,
  type MarchStep,
  TERRITORY_TOPICS,
  type TileDetail,
  type WorldReset,
} from '../contracts'
import { type March, returnDelay, stepDelay, stepOutcome } from '../domain/march'
import { decide, headcount, type Rules, type TileEvent, type Units } from '../domain/tile'
import type { MarchRepository, TerritoryReader, TileRepository, VillageLocator } from './ports'

/** Réserves de ressources d'une case : elle n'en a pas, il n'y a rien à piller. */
const NOTHING = { wood: 0, stone: 0, gold: 0, food: 0, iron: 0 }

/** Règles de la bataille du Village, appliquées à la garnison d'une case, sans rempart. */
const rules: Rules = {
  fight(attackers, defenders) {
    const { victory, attackerLosses, defenderLosses } = fight(
      attackers,
      { ...NO_ARMY, ...defenders } as Army,
      0,
      NOTHING,
    )
    return { victory, attackerLosses, defenderLosses }
  },
}

/** Effectif complet, chaque sorte d'unités absente valant zéro. */
const full = (units: Units) => ({ ...NO_ARMY, ...units }) as Army

/** Carte courante : son numéro et la graine de son terrain. */
interface World {
  world: number
  seed: number
}

/** Message d'annonce d'une case au village d'un joueur, avec sa production sur la carte. */
function tileUpdate(
  map: World,
  playerId: string,
  tileId: string,
  seq: number,
  held: boolean,
): NewMessage {
  const hex = hexOf(tileId)
  const payload: TileUpdateRequest = {
    playerId,
    tileId,
    seq,
    held,
    yield: hex ? yieldOf(hex, map.seed) : {},
    world: map.world,
  }
  return { topic: REALM_TOPICS.tileUpdate, payload }
}

/**
 * Pas d'une marche, programmé à son échéance : le départ plus autant de pas que son rang. Les
 * échéances ne dépendent pas de l'instant où le pas précédent a été traité : une marche en
 * retard rattrape tous ses pas échus en une seule distribution.
 */
function stepMessage(march: March, index: number, now: number): NewMessage {
  const payload: MarchStep = { expeditionId: march.expeditionId, index }
  const delayMs = stepDelay(march, index, now)
  return { topic: TERRITORY_TOPICS.step, payload, delayMs }
}

/** Issue du combat d'un raid en chemin, annoncée à sa marche : elle reprend, ou s'arrête. */
function engagedMessage(expeditionId: string, tileId: string, survivors: Units | null): NewMessage {
  const payload: MarchEngaged = { expeditionId, tileId, survivors }
  return { topic: TERRITORY_TOPICS.engaged, payload }
}

/** Message de rapport de bataille, pour l'un des deux camps. */
function report(payload: TerritoryReportRequest): NewMessage {
  return { topic: REALM_TOPICS.territoryReport, payload }
}

/** Message de retour de troupes au village, différé de la durée du trajet. */
function unitsReturn(
  playerId: string,
  returnId: string,
  units: Units,
  tileId: string,
  returnTo: string | undefined,
): NewMessage {
  const hex = hexOf(tileId)
  // Un trajet ancien, sans case de retour, rentre à la case que donne l'identifiant du joueur.
  const home = (returnTo && hexOf(returnTo)) || coordinatesOf(playerId)
  const delayMs = hex ? travelBetweenMs(units, hex, home) : 0
  const payload: UnitsReturnRequest = { playerId, returnId, units }
  return { topic: REALM_TOPICS.unitsReturn, payload, delayMs }
}

/** Messages adressés aux villages concernés par un événement d'une case. */
function messagesOf(map: World, tileId: string, event: TileEvent): NewMessage[] {
  const none = full({})
  switch (event.type) {
    // Les villages ont déjà oublié leurs terres : la libération ne leur est pas annoncée.
    case 'TileCleared':
      return []
    case 'TileOccupied': {
      const { data } = event
      return [
        ...(data.claimed ? [tileUpdate(map, data.playerId, tileId, data.seq, true)] : []),
        report({
          playerId: data.playerId,
          reportId: `${data.expeditionId}:attack`,
          expeditionId: data.expeditionId,
          tileId,
          role: 'attack',
          opponentId: '',
          opponentName: '',
          outcome: 'victory',
          losses: none,
          enemyLosses: none,
        }),
      ]
    }
    case 'TileConquered': {
      const { data } = event
      const attackerLosses = full(data.attackerLosses)
      const defenderLosses = full(data.defenderLosses)
      return [
        tileUpdate(map, data.playerId, tileId, data.seq, true),
        tileUpdate(map, data.previousId, tileId, data.seq, false),
        report({
          playerId: data.playerId,
          reportId: `${data.expeditionId}:attack`,
          expeditionId: data.expeditionId,
          tileId,
          role: 'attack',
          opponentId: data.previousId,
          opponentName: data.previousName,
          outcome: 'victory',
          losses: attackerLosses,
          enemyLosses: defenderLosses,
        }),
        report({
          playerId: data.previousId,
          reportId: `${data.expeditionId}:defense`,
          expeditionId: null,
          tileId,
          role: 'defense',
          opponentId: data.playerId,
          opponentName: data.playerName,
          outcome: 'defeat',
          losses: defenderLosses,
          enemyLosses: attackerLosses,
        }),
      ]
    }
    case 'TileRaided': {
      // Le raid a défait la garnison : la case est libérée, et il poursuit sa marche.
      const { data } = event
      const attackerLosses = full(data.attackerLosses)
      const defenderLosses = full(data.defenderLosses)
      const continues = headcount(data.survivors) > 0
      return [
        tileUpdate(map, data.previousId, tileId, data.seq, false),
        report({
          playerId: data.playerId,
          reportId: `${data.expeditionId}:attack:${tileId}`,
          expeditionId: data.expeditionId,
          tileId,
          role: 'attack',
          opponentId: data.previousId,
          opponentName: data.previousName,
          outcome: 'victory',
          losses: attackerLosses,
          enemyLosses: defenderLosses,
          continues,
        }),
        report({
          playerId: data.previousId,
          reportId: `${data.expeditionId}:defense:${tileId}`,
          expeditionId: null,
          tileId,
          role: 'defense',
          opponentId: data.playerId,
          opponentName: data.playerName,
          outcome: 'defeat',
          losses: defenderLosses,
          enemyLosses: attackerLosses,
        }),
        engagedMessage(data.expeditionId, tileId, continues ? data.survivors : null),
      ]
    }
    case 'AssaultRepelled': {
      const { data } = event
      const attackerLosses = full(data.attackerLosses)
      const defenderLosses = full(data.defenderLosses)
      return [
        ...(data.passing ? [engagedMessage(data.expeditionId, tileId, null)] : []),
        report({
          playerId: data.playerId,
          reportId: `${data.expeditionId}:attack`,
          expeditionId: data.expeditionId,
          tileId,
          role: 'attack',
          opponentId: data.ownerId,
          opponentName: data.ownerName,
          outcome: 'defeat',
          losses: attackerLosses,
          enemyLosses: defenderLosses,
        }),
        report({
          playerId: data.ownerId,
          reportId: `${data.expeditionId}:defense`,
          expeditionId: null,
          tileId,
          role: 'defense',
          opponentId: data.playerId,
          opponentName: data.playerName,
          outcome: 'victory',
          losses: defenderLosses,
          enemyLosses: attackerLosses,
        }),
      ]
    }
    case 'ExpeditionBlocked': {
      // L'expédition n'a pas pu s'établir : elle est close, et ses troupes font demi-tour.
      const { data } = event
      return [
        ...(data.passing ? [engagedMessage(data.expeditionId, tileId, null)] : []),
        report({
          playerId: data.playerId,
          reportId: `${data.expeditionId}:attack`,
          expeditionId: data.expeditionId,
          tileId,
          role: 'attack',
          opponentId: '',
          opponentName: '',
          outcome: 'defeat',
          losses: none,
          enemyLosses: none,
        }),
        unitsReturn(data.playerId, `${data.expeditionId}:back`, data.units, tileId, data.returnTo),
      ]
    }
    case 'GarrisonRecalled': {
      const { data } = event
      return [
        tileUpdate(map, data.playerId, tileId, data.seq, false),
        unitsReturn(data.playerId, data.returnId, data.units, tileId, data.returnTo),
      ]
    }
  }
}

/** Résultat d'une commande de joueur sur une case. */
export type TileResult = { ok: true } | { ok: false; error: { code: 'NOT_OWNER' | 'NOT_FOUND' } }

/** Résultat du rappel d'une expédition en marche. */
export type MarchResult =
  | { ok: true; returnsAt: number }
  | { ok: false; error: { code: 'NOT_FOUND' | 'NOT_MARCHING' } }

/**
 * Service applicatif du Territoire : il fait arriver les expéditions sur les cases, rappelle
 * les garnisons, et présente la carte du territoire.
 */
export function createTerritoryService(
  repo: TileRepository,
  reader: TerritoryReader,
  villageOwner: VillageLocator,
  {
    dispatch,
    clock = () => Date.now(),
    marches,
  }: { dispatch?: () => Promise<unknown>; clock?: () => number; marches?: MarchRepository },
) {
  /** Arrivée d'une expédition, remise par la boîte d'envoi à l'échéance de son trajet. */
  function arrive(request: ExpeditionArrival, passing = false) {
    return withOptimisticRetry(async () => {
      // Une expédition partie sur une carte précédente s'efface : ses troupes sont déjà rentrées
      // au village lors du changement de carte. Une expédition d'une carte que le Territoire
      // n'a pas encore adoptée attend : le message sera retenté.
      const map = await repo.world()
      if ((request.world ?? 0) < map.world) return
      if ((request.world ?? 0) > map.world) {
        throw new Error(`Carte ${request.world} pas encore adoptée`)
      }
      const blocked = (await villageOwner(request.tileId)) !== null
      const { state, version } = await repo.load(request.tileId)
      const decision = decide(
        state,
        { type: 'Arrive', ...request, blocked, passing },
        clock(),
        rules,
      )
      if (!decision.ok) throw new Error(`Arrivée ${request.expeditionId} impossible`)
      const messages = decision.events.flatMap((event) => messagesOf(map, request.tileId, event))
      await repo.save(request.tileId, version, decision.events, messages)
    })
  }

  function marchRepository() {
    if (!marches) throw new Error('Marches non configurées')
    return marches
  }

  /**
   * Départ d'une marche, annoncé par le Village : l'armée quitte son lieu, et son premier pas
   * est programmé. Une marche déjà commencée ne repart pas.
   */
  function startMarch(request: ExpeditionMarch) {
    return withOptimisticRetry(async () => {
      const map = await repo.world()
      if ((request.world ?? 0) < map.world) return
      if ((request.world ?? 0) > map.world) {
        throw new Error(`Carte ${request.world} pas encore adoptée`)
      }
      const store = marchRepository()
      const { state, version } = await store.load(request.expeditionId)
      if (state.status !== 'none') return
      const march: March = { ...request, world: request.world ?? 0 }
      await store.save(
        request.expeditionId,
        version,
        [{ type: 'MarchStarted', data: { ...march, at: clock() } }],
        [stepMessage(march, 0, clock())],
      )
    })
  }

  /**
   * Pas d'une marche : l'armée atteint une case de son chemin. Elle la traverse, ou s'y arrête
   * pour l'assaillir, l'occuper ou faire demi-tour devant un village. Un pas en double, ou
   * d'une marche rappelée, ne produit rien.
   */
  async function step({ expeditionId, index }: MarchStep) {
    const store = marchRepository()
    const engaged = await withOptimisticRetry(
      async (): Promise<{
        arrival: ExpeditionArrival
        passing: boolean
      } | null> => {
        const { state, version } = await store.load(expeditionId)
        const { march } = state
        if (!march) return null
        const arrival = (tileId: string) => ({
          arrival: {
            expeditionId,
            playerId: march.playerId,
            playerName: march.playerName,
            tileId,
            units: march.units,
            world: march.world,
            returnTo: march.returnTo,
          },
          passing: march.raid !== undefined,
        })
        // Un pas rejoué sur une armée déjà arrêtée reprend son arrivée, qui est idempotente.
        if (state.status === 'halted' && index === state.index) {
          return arrival(march.path[index] as string)
        }
        if (state.status !== 'marching' || index !== state.index + 1) return null
        const at = clock()
        // Une marche d'une carte précédente s'efface : ses troupes sont déjà rentrées.
        if (march.world < (await repo.world()).world) {
          await store.save(expeditionId, version, [{ type: 'MarchEnded', data: { index, at } }], [])
          return null
        }
        const tileId = march.path[index] as string
        const owner = await villageOwner(tileId)
        const holder = (await repo.load(tileId)).state.owner?.id ?? null
        const outcome = stepOutcome(march, index, holder, owner)
        // Un raid arrivé au bout de son chemin : la bataille est livrée au village visé, par le
        // Village, et la marche est close dans la même transaction.
        if (outcome === 'arrive' && march.raid) {
          const raid: RaidRequest = {
            raidId: expeditionId,
            attackerId: march.playerId,
            attackerName: march.playerName,
            defenderId: march.raid.defenderId,
            units: full(march.units),
            returnMs: march.stepMs * march.path.length,
          }
          await store.save(
            expeditionId,
            version,
            [{ type: 'MarchEnded', data: { index, at } }],
            [{ topic: REALM_TOPICS.raid, payload: raid }],
          )
          return null
        }
        if (outcome === 'pass') {
          await store.save(
            expeditionId,
            version,
            [{ type: 'MarchAdvanced', data: { index, at } }],
            [stepMessage(march, index + 1, at)],
          )
          return null
        }
        // L'armée s'arrête sur la case : elle ne peut plus être rappelée avant l'issue.
        await store.save(expeditionId, version, [{ type: 'MarchHalted', data: { index, at } }], [])
        return arrival(tileId)
      },
    )
    if (!engaged) return
    // L'armée s'arrête sur la case : la case décide (occupation, assaut ou demi-tour). L'arrivée
    // est idempotente : un nouvel essai ne la rejoue pas. Un raid apprend l'issue du combat par
    // un message de la case (engaged) ; toute autre marche est close ici.
    await arrive(engaged.arrival, engaged.passing)
    if (engaged.passing) return
    await withOptimisticRetry(async () => {
      const { state, version } = await store.load(expeditionId)
      if (state.status !== 'halted') return
      await store.save(
        expeditionId,
        version,
        [{ type: 'MarchEnded', data: { index, at: clock() } }],
        [],
      )
    })
  }

  /**
   * Issue du combat d'un raid sur une case de son chemin : vainqueur, il reprend sa marche avec
   * ses survivants ; sinon sa marche est close. Une issue en double ne produit rien.
   */
  function engaged({ expeditionId, tileId, survivors }: MarchEngaged) {
    const store = marchRepository()
    return withOptimisticRetry(async () => {
      const { state, version } = await store.load(expeditionId)
      const { march } = state
      const { index } = state
      if (!march || state.status !== 'halted' || march.path[index] !== tileId) return
      const at = clock()
      if (!survivors || headcount(survivors) === 0) {
        await store.save(expeditionId, version, [{ type: 'MarchEnded', data: { index, at } }], [])
        return
      }
      await store.save(
        expeditionId,
        version,
        [{ type: 'MarchFought', data: { index, units: survivors, at } }],
        [stepMessage(march, index + 1, at)],
      )
    })
  }

  /**
   * Rappel d'une expédition par son joueur : l'armée fait demi-tour et refait le chemin
   * parcouru. Le Village en est averti, puis récupère ses troupes à leur retour.
   */
  async function recallMarch(playerId: string, expeditionId: string): Promise<MarchResult> {
    const store = marchRepository()
    const result = await withOptimisticRetry(async (): Promise<MarchResult> => {
      const { state, version } = await store.load(expeditionId)
      const { march } = state
      if (!march || march.playerId !== playerId) return { ok: false, error: { code: 'NOT_FOUND' } }
      if (state.status !== 'marching') return { ok: false, error: { code: 'NOT_MARCHING' } }
      const at = clock()
      const delayMs = returnDelay(march, at)
      const returnsAt = at + delayMs
      const back: UnitsReturnRequest = {
        playerId,
        returnId: `${expeditionId}:recall`,
        units: march.units,
      }
      const notice: ExpeditionRecallRequest = { playerId, expeditionId, returnsAt }
      await store.save(
        expeditionId,
        version,
        [{ type: 'MarchRecalled', data: { index: state.index, at, returnsAt } }],
        [
          { topic: REALM_TOPICS.expeditionRecall, payload: notice },
          { topic: REALM_TOPICS.unitsReturn, payload: back, delayMs },
        ],
      )
      return { ok: true, returnsAt }
    })
    if (result.ok) await dispatch?.()
    return result
  }

  /** Rappelle la garnison d'une case : elle rentre au village, et la case redevient libre. */
  async function recall(playerId: string, tileId: string): Promise<TileResult> {
    if (!hexOf(tileId)) return { ok: false, error: { code: 'NOT_FOUND' } }
    const result = await withOptimisticRetry(async (): Promise<TileResult> => {
      const map = await repo.world()
      const { state, version } = await repo.load(tileId)
      const decision = decide(
        state,
        { type: 'Recall', playerId, returnId: crypto.randomUUID() },
        clock(),
        rules,
      )
      if (!decision.ok) return decision
      const messages = decision.events.flatMap((event) => messagesOf(map, tileId, event))
      await repo.save(tileId, version, decision.events, messages)
      return { ok: true }
    })
    if (result.ok) await dispatch?.()
    return result
  }

  /**
   * Nouvelle carte, annoncée par le Village : elle est adoptée, puis chaque case tenue est
   * libérée et sa garnison dissoute. Une carte déjà adoptée ne produit rien.
   */
  async function reset(request: WorldReset) {
    const adopted = await withOptimisticRetry(async () => {
      const current = await repo.world()
      if (request.world <= current.world) return false
      await repo.adoptWorld(current.version, request, clock())
      return true
    })
    if (!adopted) return
    for (const tileId of await repo.heldTiles()) {
      await withOptimisticRetry(async () => {
        const { state, version } = await repo.load(tileId)
        const decision = decide(state, { type: 'Clear', world: request.world }, clock(), rules)
        if (decision.ok && decision.events.length > 0) {
          await repo.save(tileId, version, decision.events, [])
        }
      })
    }
  }

  /** Détail d'une case : la garnison n'est détaillée que pour son propriétaire. */
  async function detail(playerId: string, tileId: string): Promise<TileDetail | null> {
    if (!hexOf(tileId)) return null
    const { state } = await repo.load(tileId)
    if (!state.owner) return null
    const mine = state.owner.id === playerId
    return {
      tileId,
      ownerId: state.owner.id,
      ownerName: state.owner.name,
      garrison: headcount(state.garrison),
      units: mine ? state.garrison : null,
    }
  }

  return {
    arrive,
    startMarch,
    step,
    engaged,
    recallMarch,
    recall,
    reset,
    detail,
    map: () => reader.map(),
  }
}

export type TerritoryService = ReturnType<typeof createTerritoryService>
