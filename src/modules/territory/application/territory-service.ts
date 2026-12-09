import {
  type Army,
  coordinatesOf,
  fight,
  hexOf,
  NO_ARMY,
  REALM_TOPICS,
  type TerritoryReportRequest,
  type TileUpdateRequest,
  travelBetweenMs,
  type UnitsReturnRequest,
  yieldOf,
} from '@/modules/realm/contracts'
import { withOptimisticRetry } from '@/platform/event-store/retry'
import type { NewMessage } from '@/platform/outbox/outbox'
import type { ExpeditionArrival, TileDetail } from '../contracts'
import { decide, headcount, type Rules, type TileEvent, type Units } from '../domain/tile'
import type { TerritoryReader, TileRepository, VillageLocator } from './ports'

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

/** Message d'annonce d'une case au village d'un joueur. */
function tileUpdate(playerId: string, tileId: string, seq: number, held: boolean): NewMessage {
  const hex = hexOf(tileId)
  const payload: TileUpdateRequest = {
    playerId,
    tileId,
    seq,
    held,
    yield: hex ? yieldOf(hex) : {},
  }
  return { topic: REALM_TOPICS.tileUpdate, payload }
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
function messagesOf(tileId: string, event: TileEvent): NewMessage[] {
  const none = full({})
  switch (event.type) {
    case 'TileOccupied': {
      const { data } = event
      return [
        ...(data.claimed ? [tileUpdate(data.playerId, tileId, data.seq, true)] : []),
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
        tileUpdate(data.playerId, tileId, data.seq, true),
        tileUpdate(data.previousId, tileId, data.seq, false),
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
    case 'AssaultRepelled': {
      const { data } = event
      const attackerLosses = full(data.attackerLosses)
      const defenderLosses = full(data.defenderLosses)
      return [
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
        tileUpdate(data.playerId, tileId, data.seq, false),
        unitsReturn(data.playerId, data.returnId, data.units, tileId, data.returnTo),
      ]
    }
  }
}

/** Résultat d'une commande de joueur sur une case. */
export type TileResult = { ok: true } | { ok: false; error: { code: 'NOT_OWNER' | 'NOT_FOUND' } }

/**
 * Service applicatif du Territoire : il fait arriver les expéditions sur les cases, rappelle
 * les garnisons, et présente la carte du territoire.
 */
export function createTerritoryService(
  repo: TileRepository,
  reader: TerritoryReader,
  isVillageTile: VillageLocator,
  {
    dispatch,
    clock = () => Date.now(),
  }: { dispatch?: () => Promise<unknown>; clock?: () => number },
) {
  /** Arrivée d'une expédition, remise par la boîte d'envoi à l'échéance de son trajet. */
  function arrive(request: ExpeditionArrival) {
    return withOptimisticRetry(async () => {
      const blocked = await isVillageTile(request.tileId)
      const { state, version } = await repo.load(request.tileId)
      const decision = decide(state, { type: 'Arrive', ...request, blocked }, clock(), rules)
      if (!decision.ok) throw new Error(`Arrivée ${request.expeditionId} impossible`)
      const messages = decision.events.flatMap((event) => messagesOf(request.tileId, event))
      await repo.save(request.tileId, version, decision.events, messages)
    })
  }

  /** Rappelle la garnison d'une case : elle rentre au village, et la case redevient libre. */
  async function recall(playerId: string, tileId: string): Promise<TileResult> {
    if (!hexOf(tileId)) return { ok: false, error: { code: 'NOT_FOUND' } }
    const result = await withOptimisticRetry(async (): Promise<TileResult> => {
      const { state, version } = await repo.load(tileId)
      const decision = decide(
        state,
        { type: 'Recall', playerId, returnId: crypto.randomUUID() },
        clock(),
        rules,
      )
      if (!decision.ok) return decision
      const messages = decision.events.flatMap((event) => messagesOf(tileId, event))
      await repo.save(tileId, version, decision.events, messages)
      return { ok: true }
    })
    if (result.ok) await dispatch?.()
    return result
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

  return { arrive, recall, detail, map: () => reader.map() }
}

export type TerritoryService = ReturnType<typeof createTerritoryService>
