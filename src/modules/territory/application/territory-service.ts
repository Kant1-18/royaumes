import { ARCHIVE_GAME, gameOf, qualify } from '@/modules/games/contracts'
import {
  type Army,
  COLONY_RANGE,
  CORE_RADIUS,
  coordinatesOf,
  EXPEDITION_RANGE,
  type ExpeditionRecallRequest,
  fight,
  type GarrisonArrivedRequest,
  type Hex,
  hexDistance,
  hexesWithin,
  hexOf,
  isClaimable,
  isShip,
  NO_ARMY,
  neighbours,
  type RaidRequest,
  REALM_TOPICS,
  SETTLE_CLEARANCE,
  type SettlementRequest,
  type SiteUnifiedRequest,
  shipsOf,
  type TerritoryReportRequest,
  type TileUpdateRequest,
  terrainOf,
  tileIdOf,
  travelBetweenMs,
  type UnitsReturnRequest,
  yieldOf,
} from '@/modules/realm/contracts'
import { withOptimisticRetry } from '@/platform/event-store/retry'
import type { NewMessage } from '@/platform/outbox/outbox'
import {
  type Conquest,
  DECISION_TITLES,
  type DecisionView,
  type ExpeditionArrival,
  type ExpeditionMarch,
  type MarchEngaged,
  type MarchStep,
  TERRITORY_TOPICS,
  type TerritoryMap,
  type TileDetail,
  type TransferTile,
  type UnificationStatus,
  type UnifyTile,
  type WorldReset,
} from '../contracts'
import { type March, returnDelay, stepDelay, stepOutcome } from '../domain/march'
import {
  current as currentNobility,
  decideNobility,
  type NobilityError,
  rankOf,
  rankOfSites,
  type Title,
  VILLAGE_STAGE_RANGES,
} from '../domain/nobility'
import { decide, headcount, type Rules, type TileEvent, type Units } from '../domain/tile'
import {
  type MarchRepository,
  NO_PACTS,
  type NobilityRepository,
  type Pacts,
  type SiteLocator,
  type TerritoryReader,
  type TileRepository,
  type VillageLocator,
} from './ports'

/** Étape d'unification du village : 0 avant la première, 2 une fois achevée. */
function villageStage(sites: Record<string, { kind: string; stage?: number }>, site: string) {
  const village = sites[site]
  return village ? (village.stage ?? VILLAGE_STAGE_RANGES.length) : 0
}

/** Terrains qui ne sont pas requis pour unifier un territoire, mais qui y entrent. */
const FREE_TERRAINS = new Set(['water', 'mountain'])

/** Réserves de ressources d'une case : elle n'en a pas, il n'y a rien à piller. */
const NOTHING = { wood: 0, stone: 0, gold: 0, food: 0, iron: 0 }

/** Règles de la bataille du Village, appliquées à la garnison d'une case, sans rempart. */
const rules: Rules = {
  fight(attackers, defenders, naval, might = 1) {
    if (naval) return navalBattle(attackers, defenders)
    const { victory, attackerLosses, defenderLosses } = fight(
      attackers,
      { ...NO_ARMY, ...defenders } as Army,
      0,
      NOTHING,
      { attackFactor: might },
    )
    return { victory, attackerLosses, defenderLosses }
  },
}

/**
 * Bataille navale : seuls les navires combattent. Les troupes embarquées partagent le sort de
 * leur flotte : toutes perdues avec elle, ou dans la même proportion que ses navires.
 */
export function navalBattle(attackers: Units, defenders: Units) {
  const outcome = fight(
    shipsOf(attackers),
    { ...NO_ARMY, ...shipsOf(defenders) } as Army,
    0,
    NOTHING,
  )
  const share = (army: Units, losses: Units) => {
    const ships = headcount(shipsOf(army) as Units)
    return ships === 0 ? 1 : headcount(shipsOf(losses) as Units) / ships
  }
  const sink = (army: Units, ratio: number): Units =>
    Object.fromEntries(
      Object.entries(army).map(([unit, n]) => [
        unit,
        isShip(unit as keyof Army) ? 0 : Math.round(n * Math.min(1, ratio)),
      ]),
    )
  const withCargo = (army: Units, losses: Units) => {
    const cargo = sink(army, share(army, losses))
    return Object.fromEntries(
      Object.keys({ ...army, ...losses }).map((unit) => [
        unit,
        (losses[unit] ?? 0) + (cargo[unit] ?? 0),
      ]),
    )
  }
  return {
    victory: outcome.victory,
    attackerLosses: withCargo(attackers, outcome.attackerLosses),
    defenderLosses: withCargo(defenders, outcome.defenderLosses),
  }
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
  unified = false,
): NewMessage {
  const hex = hexOf(tileId)
  const payload: TileUpdateRequest = {
    playerId,
    tileId,
    seq,
    held,
    yield: hex ? yieldOf(hex, map.seed) : {},
    world: map.world,
    ...(unified ? { unified } : {}),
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
  immediate = false,
): NewMessage {
  const hex = hexOf(tileId)
  // Un trajet ancien, sans case de retour, rentre à la case que donne l'identifiant du joueur.
  const home = (returnTo && hexOf(returnTo)) || coordinatesOf(playerId)
  const delayMs = hex && !immediate ? travelBetweenMs(units, hex, home) : 0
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
    // Terre d'un bourg conquis : l'ancien maître la perd, le nouveau la gagne, unifiée.
    case 'TileTransferred': {
      const { data } = event
      return [
        tileUpdate(map, data.from, tileId, data.seq, false),
        tileUpdate(map, data.to, tileId, data.seq, true, true),
      ]
    }
    // Une case unifiée reste tenue : son village apprend qu'elle porte ses expéditions.
    case 'TileUnified': {
      const { data } = event
      return data.seq === undefined
        ? []
        : [tileUpdate(map, data.playerId, tileId, data.seq, true, true)]
    }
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
      // Une garnison rappelée est aussitôt disponible au village.
      return [
        tileUpdate(map, data.playerId, tileId, data.seq, false),
        unitsReturn(data.playerId, data.returnId, data.units, tileId, data.returnTo, true),
      ]
    }
  }
}

/** Résultat d'une commande de joueur sur une case. */
export type TileResult =
  | { ok: true }
  | { ok: false; error: { code: 'NOT_OWNER' | 'NOT_FOUND' | 'UNIFIED' } }

/** Résultat d'une unification de territoire. */
export type UnifyResult =
  | { ok: true; rank: number }
  | {
      ok: false
      error: NobilityError | { code: 'NOT_FOUND' } | { code: 'NOT_CONTROLLED'; missing: number }
    }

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
    sites,
    nobility,
    pacts = NO_PACTS,
    spies,
    civOf,
  }: {
    /** Règles des ères de la partie, fournies par le module Parties. */
    civOf?: (game: string) => Promise<boolean>
    /** Traités entre seigneurs, fournis par la Diplomatie. */
    pacts?: Pacts
    /** Vrai si le joueur voit le détail des troupes ennemies (Intrigue), d'après le Village. */
    spies?: (playerId: string) => Promise<boolean>
    dispatch?: () => Promise<unknown>
    clock?: () => number
    marches?: MarchRepository
    /** Villages et colonies de la carte, et noblesse des joueurs : pour l'unification. */
    sites?: SiteLocator
    nobility?: NobilityRepository
  },
) {
  /**
   * Portée d'une partie : les cases, la carte, les villages et la carte du territoire de cette
   * partie seulement. Chaque point d'entrée ouvre la portée de la partie de son joueur.
   */
  function scope(game: string) {
    return {
      game,
      load: (tileId: string) => repo.load(qualify(game, tileId)),
      save: (tileId: string, version: number, events: TileEvent[], messages: NewMessage[]) =>
        repo.save(qualify(game, tileId), version, events, messages),
      world: () => repo.world(game),
      heldTiles: () => repo.heldTiles(game),
      villageOwner: (tileId: string) => villageOwner(game, tileId),
      sites: async () => (sites ? sites(game) : []),
      /** Règles des ères : la partie a été créée depuis leur arrivée. */
      civ: async () => (civOf && game !== ARCHIVE_GAME ? civOf(game) : false),
      map: () => reader.map(game),
    }
  }
  /** Portée de la partie d'un joueur, désigné par son siège. */
  const scopeOf = (seat: string) => scope(gameOf(seat))

  /**
   * Vrai si un colon peut s'installer sur la case : ni village ni colonie dessus, et aucun lieu
   * ni aucune terre d'un autre joueur à moins de SETTLE_CLEARANCE cases.
   */
  async function settleable(playerId: string, tileId: string) {
    const g = scopeOf(playerId)
    const center = hexOf(tileId)
    if (!center || (await g.villageOwner(tileId)) !== null) return false
    const near = [center, ...hexesWithin(center, SETTLE_CLEARANCE)]
    const ids = new Set(near.map(tileIdOf))
    const places = sites ? await g.sites() : []
    if (places.some((place) => place.playerId !== playerId && ids.has(place.tileId))) return false
    for (const id of ids) {
      const owner = (await g.load(id)).state.owner
      if (owner && owner.id !== playerId) return false
    }
    return true
  }

  /** Arrivée d'une expédition, remise par la boîte d'envoi à l'échéance de son trajet. */
  function arrive(request: ExpeditionArrival, passing = false) {
    const g = scopeOf(request.playerId)
    return withOptimisticRetry(async () => {
      // Une expédition partie sur une carte précédente s'efface : ses troupes sont déjà rentrées
      // au village lors du changement de carte. Une expédition d'une carte que le Territoire
      // n'a pas encore adoptée attend : le message sera retenté.
      const map = await g.world()
      if ((request.world ?? 0) < map.world) return
      if ((request.world ?? 0) > map.world) {
        throw new Error(`Carte ${request.world} pas encore adoptée`)
      }
      // Un village ou une colonie occupe la case ; ou bien elle est au cœur protégé de la
      // capitale d'un autre seigneur, où il ne s'établit pas (un raid de passage, si). L'ancienne
      // partie, fondée avant cette règle, en est exemptée.
      const center = hexOf(request.tileId)
      const core =
        !passing &&
        gameOf(request.playerId) !== ARCHIVE_GAME &&
        center !== null &&
        (await g.sites()).some(
          (site) =>
            site.kind === 'village' &&
            site.playerId !== request.playerId &&
            site.tileId !== request.tileId &&
            hexDistance(hexOf(site.tileId) ?? { x: -99, y: -99 }, center) <= CORE_RADIUS,
        )
      const { state, version } = await g.load(request.tileId)
      // Un traité interdit d'assaillir la case d'un seigneur lié : l'armée rentre.
      const holder = state.owner?.id
      const bound =
        holder !== undefined &&
        holder !== request.playerId &&
        (await pacts.forbidsAttack(request.playerId, holder))
      const blocked = core || bound || (await g.villageOwner(request.tileId)) !== null
      // Sur l'eau, la bataille est navale.
      const hex = hexOf(request.tileId)
      const naval = hex !== null && terrainOf(hex, map.seed) === 'water'
      const decision = decide(
        state,
        { type: 'Arrive', ...request, blocked, passing, naval },
        clock(),
        rules,
      )
      if (!decision.ok) throw new Error(`Arrivée ${request.expeditionId} impossible`)
      const messages = decision.events.flatMap((event) => messagesOf(map, request.tileId, event))
      await g.save(request.tileId, version, decision.events, messages)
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
    const g = scopeOf(request.playerId)
    return withOptimisticRetry(async () => {
      const map = await g.world()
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
        const g = scopeOf(march.playerId)
        const arrival = (tileId: string) => ({
          arrival: {
            expeditionId,
            playerId: march.playerId,
            playerName: march.playerName,
            tileId,
            units: march.units,
            world: march.world,
            returnTo: march.returnTo,
            ...(march.might ? { might: march.might } : {}),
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
        if (march.world < (await g.world()).world) {
          await store.save(expeditionId, version, [{ type: 'MarchEnded', data: { index, at } }], [])
          return null
        }
        const tileId = march.path[index] as string
        const owner = await g.villageOwner(tileId)
        // Une case unifiée se traverse librement : elle n'a pas de garnison à combattre.
        const tile = (await g.load(tileId)).state
        const owned = tile.unified ? null : (tile.owner?.id ?? null)
        // Droit de passage : la case d'un seigneur qui l'accorde se traverse sans combat.
        const holder =
          owned !== null &&
          owned !== march.playerId &&
          index < march.path.length - 1 &&
          (await pacts.grantsPassage(march.playerId, owned))
            ? null
            : owned
        const outcome = stepOutcome(march, index, holder, owner)
        // Un colon ne combat pas : une route barrée, ou un voisin trop proche à l'arrivée, le
        // fait rentrer avec son escorte. Sinon, la colonie est fondée, l'escorte en garnison.
        if (march.settle && outcome !== 'pass') {
          const founded = outcome === 'arrive' && (await settleable(march.playerId, tileId))
          const { settler: _settler, ...escort } = march.units
          const payload: SettlementRequest = {
            playerId: march.playerId,
            expeditionId,
            tileId,
            outcome: founded ? 'founded' : 'failed',
            colonyId: march.settle.colonyId,
            name: march.settle.name,
            garrison: escort,
            cost: march.settle.cost,
          }
          await store.save(
            expeditionId,
            version,
            [{ type: 'MarchEnded', data: { index, at } }],
            [
              { topic: REALM_TOPICS.settlement, payload },
              ...(founded
                ? []
                : [
                    unitsReturn(
                      march.playerId,
                      `${expeditionId}:settler-back`,
                      march.units,
                      tileId,
                      march.returnTo,
                    ),
                  ]),
            ],
          )
          return null
        }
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
            ...(march.raid.site ? { site: march.raid.site } : {}),
            ...(march.raid.conquest ? { conquest: true } : {}),
          }
          await store.save(
            expeditionId,
            version,
            [{ type: 'MarchEnded', data: { index, at } }],
            [{ topic: REALM_TOPICS.raid, payload: raid }],
          )
          return null
        }
        // Des renforts arrivés à la case de leur bourg : le Village les y range, et la marche
        // est close dans la même transaction.
        if (outcome === 'arrive' && march.garrison) {
          const payload: GarrisonArrivedRequest = {
            playerId: march.playerId,
            expeditionId,
            site: tileId,
            units: full(march.units),
          }
          await store.save(
            expeditionId,
            version,
            [{ type: 'MarchEnded', data: { index, at } }],
            [{ topic: REALM_TOPICS.garrisonArrived, payload }],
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
    const result = await recallTile(playerId, tileId)
    if (result.ok) await dispatch?.()
    return result
  }

  /** Rappel d'une garnison, sans distribuer la boîte d'envoi. */
  async function recallTile(playerId: string, tileId: string): Promise<TileResult> {
    const g = scopeOf(playerId)
    if (!hexOf(tileId)) return { ok: false, error: { code: 'NOT_FOUND' } }
    return withOptimisticRetry(async (): Promise<TileResult> => {
      const map = await g.world()
      const { state, version } = await g.load(tileId)
      const decision = decide(
        state,
        { type: 'Recall', playerId, returnId: crypto.randomUUID() },
        clock(),
        rules,
      )
      if (!decision.ok) return decision
      const messages = decision.events.flatMap((event) => messagesOf(map, tileId, event))
      await g.save(tileId, version, decision.events, messages)
      return { ok: true }
    })
  }

  /** Cases gardées par les troupes du joueur, hors terres unifiées (qui n'ont plus de garnison). */
  async function garrisonedLands(playerId: string) {
    const g = scopeOf(playerId)
    return (await g.map()).tiles
      .filter((tile) => tile.ownerId === playerId && !tile.unified)
      .map((tile) => tile.tileId)
  }

  /**
   * Décision « rappeler les garnisons » : toutes les troupes des cases tenues rentrent aussitôt
   * au village, et ces cases redeviennent libres. Renvoie le nombre de cases rappelées.
   */
  async function recallGarrisons(playerId: string): Promise<UnifyResult> {
    const g = scopeOf(playerId)
    const deps = nobilityRepository()
    const { world } = await g.world()
    const { state } = await deps.nobility.load(playerId)
    const sites = currentNobility(state, world).sites
    if (!Object.values(sites).some((site) => site.kind === 'village')) {
      return { ok: false, error: { code: 'VILLAGE_FIRST' } }
    }
    const lands = await garrisonedLands(playerId)
    if (lands.length === 0) return { ok: false, error: { code: 'NOTHING_TO_UNIFY' } }
    for (const tileId of lands) await recallTile(playerId, tileId)
    await dispatch?.()
    return { ok: true, rank: Object.keys(sites).length }
  }

  /**
   * Nouvelle carte, annoncée par le Village : elle est adoptée, puis chaque case tenue est
   * libérée et sa garnison dissoute. Une carte déjà adoptée ne produit rien.
   */
  async function reset(request: WorldReset) {
    // La remise à zéro n'existe que pour l'ancienne partie : les parties ont chacune leur carte.
    const g = scope(ARCHIVE_GAME)
    const adopted = await withOptimisticRetry(async () => {
      const current = await g.world()
      if (request.world <= current.world) return false
      await repo.adoptWorld(current.version, request, clock())
      return true
    })
    if (!adopted) return
    for (const tileId of await g.heldTiles()) {
      await withOptimisticRetry(async () => {
        const { state, version } = await g.load(tileId)
        const decision = decide(state, { type: 'Clear', world: request.world }, clock(), rules)
        if (decision.ok && decision.events.length > 0) {
          await g.save(tileId, version, decision.events, [])
        }
      })
    }
  }

  function nobilityRepository() {
    if (!nobility || !sites) throw new Error('Noblesse non configurée')
    return { nobility, sites }
  }

  /**
   * Avancement de l'unification du territoire autour d'un lieu du joueur : toutes les cases
   * occupables à sa portée (6 cases autour du village, 4 autour d'une colonie) doivent être
   * tenues par lui. Les cases d'un village ou d'une colonie, et les terres unifiées d'un autre
   * joueur, ne comptent pas. Null si le lieu n'est pas au joueur.
   */
  async function unification(playerId: string, site: string): Promise<UnificationStatus | null> {
    const g = scopeOf(playerId)
    const deps = nobilityRepository()
    const all = await g.sites()
    const place = all.find((s) => s.tileId === site && s.playerId === playerId)
    const center = hexOf(site)
    if (!place || !center) return null
    const map = await g.world()
    const { state } = await deps.nobility.load(playerId)
    const done = currentNobility(state, map.world).sites
    // Règles des ères : le village s'unifie en deux étapes, sur 4 puis 6 cases.
    const civ = await g.civ()
    const stage = civ && place.kind === 'village' ? villageStage(done, site) : null
    const range =
      stage !== null
        ? (VILLAGE_STAGE_RANGES[Math.min(stage, VILLAGE_STAGE_RANGES.length - 1)] as number)
        : place.kind === 'village'
          ? EXPEDITION_RANGE
          : COLONY_RANGE
    const settled = new Set(all.map((s) => s.tileId))
    const held = new Map((await g.map()).tiles.map((tile) => [tile.tileId, tile]))
    const required = hexesWithin(center, range)
      // L'eau et la montagne ne sont pas requises : elles entrent d'elles-mêmes dans le
      // territoire à son unification.
      .filter((hex) => isClaimable(hex, map.seed) && !FREE_TERRAINS.has(terrainOf(hex, map.seed)))
      .map(tileIdOf)
      .filter((tileId) => {
        if (settled.has(tileId)) return false
        const tile = held.get(tileId)
        return !(tile?.unified && tile.ownerId !== playerId)
      })
    const missing = required.filter((tileId) => held.get(tileId)?.ownerId !== playerId)
    return {
      site,
      kind: place.kind,
      range,
      required: required.length,
      missing,
      unified: stage !== null ? stage >= VILLAGE_STAGE_RANGES.length : site in done,
      ...(stage !== null ? { stage } : {}),
      villageFirst:
        place.kind === 'colony' && !Object.values(done).some((s) => s.kind === 'village'),
      rank: rankOfSites(done, civ),
    }
  }

  /**
   * Unifie le territoire autour d'un lieu : la noblesse du joueur s'élève d'un rang, chaque
   * case du territoire lui est acquise pour de bon (sa garnison disparaît), et le Village en
   * est averti (titre, bourg).
   */
  async function unify(playerId: string, site: string): Promise<UnifyResult> {
    const g = scopeOf(playerId)
    const deps = nobilityRepository()
    const result = await withOptimisticRetry(async (): Promise<UnifyResult> => {
      const status = await unification(playerId, site)
      if (!status) return { ok: false, error: { code: 'NOT_FOUND' } }
      if (status.unified) return { ok: false, error: { code: 'ALREADY_UNIFIED' } }
      if (status.villageFirst) return { ok: false, error: { code: 'VILLAGE_FIRST' } }
      if (status.missing.length > 0) {
        return { ok: false, error: { code: 'NOT_CONTROLLED', missing: status.missing.length } }
      }
      const map = await g.world()
      const center = hexOf(site) as Hex
      const tiles = hexesWithin(center, status.range)
        .map(tileIdOf)
        .filter((tileId) => tileId !== site)
      const held = new Map((await g.map()).tiles.map((tile) => [tile.tileId, tile]))
      const settled = new Set((await g.sites()).map((place) => place.tileId))
      // Les terres du joueur, et l'eau et la montagne du territoire : à lui, ou sans maître
      // (il les revendique alors). Celles d'un autre seigneur lui restent.
      const free = new Set(
        tiles.filter((tileId) => {
          const at = hexOf(tileId)
          return (
            at !== null &&
            !settled.has(tileId) &&
            FREE_TERRAINS.has(terrainOf(at, map.seed)) &&
            isClaimable(at, map.seed) &&
            !held.has(tileId)
          )
        }),
      )
      const own = tiles.filter(
        (tileId) => free.has(tileId) || held.get(tileId)?.ownerId === playerId,
      )
      const name =
        [...held.values()].find((tile) => tile.ownerId === playerId)?.ownerName ?? 'Seigneur'
      const { state, version } = await deps.nobility.load(playerId)
      const unificationId = crypto.randomUUID()
      const civ = await g.civ()
      // Règles des ères : la seconde étape du village l'approfondit (vicomte).
      const decision = decideNobility(
        state,
        status.stage === 1
          ? { type: 'Deepen', unificationId, site, tiles: own, world: map.world }
          : {
              type: 'Unify',
              unificationId,
              playerId,
              site,
              kind: status.kind,
              tiles: own,
              world: map.world,
              civ,
            },
        clock(),
      )
      if (!decision.ok) return decision
      const messages: NewMessage[] = []
      let rank = status.rank + 1
      for (const event of decision.events) {
        if (event.type !== 'SiteUnified' && event.type !== 'SiteDeepened') continue
        rank = event.data.rank
        const stage = event.type === 'SiteDeepened' ? event.data.stage : event.data.stage
        // Le Village d'abord : le titre est annoncé avant l'unification, case par case.
        const notice: SiteUnifiedRequest = {
          playerId,
          unificationId,
          site,
          kind: event.type === 'SiteDeepened' ? 'village' : event.data.kind,
          rank: event.data.rank,
          world: event.data.world,
          ...(stage ? { stage, reach: status.range } : {}),
        }
        messages.push({ topic: REALM_TOPICS.siteUnified, payload: notice })
        for (const tileId of event.data.tiles) {
          const payload: UnifyTile = {
            tileId,
            playerId,
            unificationId,
            site,
            ...(free.has(tileId) ? { claimAs: name } : {}),
          }
          messages.push({ topic: TERRITORY_TOPICS.unifyTile, payload })
        }
      }
      await deps.nobility.save(playerId, version, decision.events, messages)
      return { ok: true, rank }
    })
    if (result.ok) await dispatch?.()
    return result
  }

  /**
   * Conquête d'un lieu (bourg ou capitale), annoncée par le village vaincu. Le vainqueur
   * l'annexe (un titre de plus) avec ses terres, sauf celles qui appartiennent aussi au
   * territoire d'un autre lieu du vaincu. Le vaincu perd le lieu, et son titre.
   * Chaque étape est idempotente : un message rejoué ne produit rien de plus.
   */
  /**
   * Terres d'un lieu (capitale ou bourg) chez son seigneur : celles qui lui appartiennent,
   * unifiées, et les cases gardées à sa portée dont il est le plus proche. La case du lieu en
   * tête. Elles passent avec lui à qui le prend.
   */
  async function siteLands(from: string, site: string, village: boolean): Promise<string[]> {
    const g = scopeOf(from)
    const deps = nobilityRepository()
    const map = await g.world()
    const loser = (await deps.nobility.load(from)).state
    const sites = currentNobility(loser, map.world).sites
    // Lieux du vaincu : sa capitale, ses colonies et bourgs, et le lieu conquis lui-même.
    const places = new Set([
      site,
      ...(await g.sites()).filter((p) => p.playerId === from).map((p) => p.tileId),
    ])
    const settled = new Set((await g.sites()).map((place) => place.tileId))
    const center = hexOf(site)
    const range = village ? EXPEDITION_RANGE : COLONY_RANGE
    // Lieu dont relève une case du vaincu : celui qu'elle porte (posé à son unification), ou
    // celui dont l'unification l'a enregistrée, ou à défaut le plus proche de ses lieux (à
    // égalité, la case reste au vaincu, sauf si c'est sa capitale qui tombe).
    const recorded = new Map<string, string>()
    for (const [place, unification] of Object.entries(sites)) {
      for (const tileId of unification.tiles) if (!recorded.has(tileId)) recorded.set(tileId, place)
    }
    const nearest = (tileId: string) => {
      const at = hexOf(tileId)
      if (!at || !center) return null
      const here = hexDistance(center, at)
      const closer = [...places].some((place) => {
        if (place === site) return false
        const hex = hexOf(place)
        if (!hex) return false
        const d = hexDistance(hex, at)
        return village ? d < here : d <= here
      })
      return closer ? null : site
    }
    const lands = [site]
    for (const tileId of await landsOf(from)) {
      if (tileId === site || settled.has(tileId)) continue
      const { state } = await g.load(tileId)
      const at = hexOf(tileId)
      let belongs: boolean
      if (state.unified) {
        // Les terres unifiées du lieu passent toutes, quelle que soit leur distance.
        const record = recorded.get(tileId)
        const owner =
          state.site && places.has(state.site)
            ? state.site
            : record && places.has(record)
              ? record
              : undefined
        belongs = owner ? owner === site : nearest(tileId) === site
      } else {
        // Une case gardée par une troupe passe si le lieu est le plus proche, à sa portée.
        belongs = !!at && !!center && hexDistance(center, at) <= range && nearest(tileId) === site
      }
      if (belongs) lands.push(tileId)
    }
    return lands
  }

  /**
   * Réparation (administration) : transfère au seigneur qui tient un lieu les terres qui lui
   * appartiennent encore chez d'autres joueurs, comme une conquête l'aurait fait (pour les
   * conquêtes faites avant la règle des terres des lieux). Renvoie le nombre de cases
   * transférées ; null si aucun lieu n'est sur cette case. Rejouée, elle ne transfère rien de
   * plus.
   */
  async function repairConquest(game: string, site: string): Promise<number | null> {
    const g = scope(game)
    const place = (await g.sites()).find((p) => p.tileId === site)
    if (!place) return null
    const winner = place.playerId
    const tiles = (await g.map()).tiles
    const toName = tiles.find((t) => t.ownerId === winner)?.ownerName ?? 'Seigneur'
    // L'ancien seigneur du lieu : celui qui tient encore des terres unifiées collées à lui
    // (celles de sa fondation, ou de son unification). Les autres joueurs ne sont pas touchés.
    const center = hexOf(site)
    const losers = [
      ...new Set(
        tiles
          .filter((t) => {
            const at = hexOf(t.tileId)
            return (
              t.unified && t.ownerId !== winner && !!at && !!center && hexDistance(at, center) === 1
            )
          })
          .map((t) => t.ownerId),
      ),
    ]
    let moved = 0
    for (const loser of losers) {
      const lands = (await siteLands(loser, site, true)).filter((tileId) => tileId !== site)
      for (const tileId of lands) {
        await transferTile({
          tileId,
          transferId: `repair-${site}`,
          from: loser,
          to: winner,
          toName,
          site,
        })
        moved++
      }
    }
    await dispatch?.()
    return moved
  }

  async function conquer(request: Conquest) {
    const g = scopeOf(request.from)
    const deps = nobilityRepository()
    const map = await g.world()
    const lands = await siteLands(request.from, request.site, request.village === true)
    // Le vainqueur d'abord : tant que le vaincu garde le bourg, ses terres restent connues.
    await withOptimisticRetry(async () => {
      const { state, version } = await deps.nobility.load(request.to)
      const decision = decideNobility(
        state,
        {
          type: 'Annex',
          unificationId: `conquest-${request.conquestId}`,
          playerId: request.to,
          site: request.site,
          tiles: lands,
          world: map.world,
          civ: await g.civ(),
        },
        clock(),
      )
      if (!decision.ok || decision.events.length === 0) return
      const messages: NewMessage[] = []
      for (const event of decision.events) {
        if (event.type !== 'SiteUnified') continue
        const notice: SiteUnifiedRequest = {
          playerId: request.to,
          unificationId: event.data.unificationId,
          site: request.site,
          kind: 'colony',
          rank: event.data.rank,
          world: map.world,
        }
        messages.push({ topic: REALM_TOPICS.siteUnified, payload: notice })
        for (const tileId of event.data.tiles) {
          const payload: TransferTile = {
            tileId,
            transferId: `conquest-${request.conquestId}`,
            from: request.from,
            to: request.to,
            toName: request.toName,
            site: request.site,
          }
          messages.push({ topic: TERRITORY_TOPICS.transferTile, payload })
        }
      }
      await deps.nobility.save(request.to, version, decision.events, messages)
    })
    await withOptimisticRetry(async () => {
      const { state, version } = await deps.nobility.load(request.from)
      const decision = decideNobility(
        state,
        { type: 'Lose', site: request.site, to: request.to, world: map.world },
        clock(),
      )
      if (!decision.ok || decision.events.length === 0) return
      await deps.nobility.save(request.from, version, decision.events, [])
    })
  }

  /** Cases tenues par un joueur, lues dans le journal : à jour, sans attendre la projection. */
  async function landsOf(playerId: string) {
    const g = scopeOf(playerId)
    const lands: string[] = []
    for (const tileId of await g.heldTiles()) {
      if ((await g.load(tileId)).state.owner?.id === playerId) lands.push(tileId)
    }
    return lands
  }

  /**
   * Terres que la décision « unifier le royaume » unifierait : celles que le joueur tient et
   * qui ne sont pas encore unifiées, reliées à l'un de ses territoires unifiés (terres
   * unifiées, village ou bourg unifié, où qu'ils soient) par une chaîne de cases qui sont à
   * lui (gardées par ses troupes, ou déjà unifiées) ou par ses colonies.
   */
  async function realmLands(playerId: string) {
    const g = scopeOf(playerId)
    const deps = nobilityRepository()
    const places = (await g.sites()).filter((place) => place.playerId === playerId)
    const village = places.find((place) => place.kind === 'village')
    if (!village) return null
    const map = await g.world()
    const unifiedSites = Object.keys(
      currentNobility((await deps.nobility.load(playerId)).state, map.world).sites,
    )
    const all = (await g.map()).tiles
    const taken = new Set(all.map((tile) => tile.tileId))
    const owned = new Map(
      all.filter((tile) => tile.ownerId === playerId).map((tile) => [tile.tileId, tile]),
    )
    const settled = new Set((await g.sites()).map((place) => place.tileId))
    const colonies = new Set(places.map((place) => place.tileId))
    // Le royaume part de tout territoire unifié du joueur : ses lieux unifiés (village,
    // bourgs) et ses terres unifiées, où qu'ils soient ; il s'étend aux cases qu'il tient et
    // à ses colonies qui s'y relient.
    const seeds = [
      ...unifiedSites.filter((site) => colonies.has(site)),
      ...[...owned.values()].filter((tile) => tile.unified).map((tile) => tile.tileId),
    ]
    const seen = new Set(seeds)
    const queue = seeds.map((id) => hexOf(id)).filter((hex): hex is Hex => hex !== null)
    const lands: string[] = []
    // Eau libre au bord des terres du royaume : il la revendique, unifiée.
    const coast = new Set<string>()
    const shore = (hex: Hex) => {
      if (terrainOf(hex, map.seed) === 'water') return
      for (const near of neighbours(hex)) {
        const id = tileIdOf(near)
        if (taken.has(id) || settled.has(id) || terrainOf(near, map.seed) !== 'water') continue
        // Sur une carte ancienne, la mer ne produit rien et ne se tient pas.
        if (!isClaimable(near, map.seed)) continue
        coast.add(id)
      }
    }
    for (const hex of queue) shore(hex)
    while (queue.length > 0) {
      const hex = queue.shift() as Hex
      for (const next of neighbours(hex)) {
        const id = tileIdOf(next)
        if (seen.has(id)) continue
        const tile = owned.get(id)
        if (!tile && !colonies.has(id)) continue
        seen.add(id)
        queue.push(next)
        shore(next)
        // Terres et eau tenues par ses troupes ou ses flottes : elles s'unifient.
        if (tile && !tile.unified) lands.push(id)
      }
    }
    return { village: village.tileId, lands: [...lands, ...coast], coast, world: map.world }
  }

  /** Décisions du joueur : ouvertes après l'unification du territoire de son village. */
  async function decisions(playerId: string): Promise<DecisionView[]> {
    const g = scopeOf(playerId)
    const deps = nobilityRepository()
    const { world } = await g.world()
    const { state } = await deps.nobility.load(playerId)
    const sites = currentNobility(state, world).sites
    const unlocked = Object.values(sites).some((site) => site.kind === 'village')
    const rank = rankOfSites(sites, await g.civ())
    // Unifier le royaume demande en outre le titre de roi.
    const royal = DECISION_TITLES['unify-realm'] as Title
    const realmOpen = unlocked && rank >= rankOf(royal)
    const realm = realmOpen ? await realmLands(playerId) : null
    return [
      { id: 'unify-realm', unlocked: realmOpen, title: royal, tiles: realm?.lands ?? [] },
      {
        id: 'recall-garrisons',
        unlocked,
        title: null,
        tiles: unlocked ? await garrisonedLands(playerId) : [],
      },
    ]
  }

  /**
   * Décision « unifier le royaume » : toutes les terres reliées au village rejoignent son
   * territoire unifié. Leurs garnisons disparaissent, comme à toute unification ; aucun titre
   * n'est gagné.
   */
  async function unifyRealm(playerId: string): Promise<UnifyResult> {
    const _g = scopeOf(playerId)
    const deps = nobilityRepository()
    const result = await withOptimisticRetry(async (): Promise<UnifyResult> => {
      const realm = await realmLands(playerId)
      if (!realm) return { ok: false, error: { code: 'NOT_FOUND' } }
      const { state, version } = await deps.nobility.load(playerId)
      const royal = DECISION_TITLES['unify-realm'] as Title
      const civ = await scopeOf(playerId).civ()
      if (rankOfSites(currentNobility(state, realm.world).sites, civ) < rankOf(royal)) {
        return { ok: false, error: { code: 'TITLE_REQUIRED', title: royal } }
      }
      const unificationId = crypto.randomUUID()
      const decision = decideNobility(
        state,
        { type: 'Extend', unificationId, tiles: realm.lands, world: realm.world },
        clock(),
      )
      if (!decision.ok) return decision
      const messages: NewMessage[] = []
      for (const event of decision.events) {
        if (event.type !== 'SiteExtended') continue
        // Nom du seigneur, pour l'eau qu'il revendique.
        const name =
          (await scopeOf(playerId).map()).tiles.find((tile) => tile.ownerId === playerId)
            ?.ownerName ?? 'Seigneur'
        for (const tileId of event.data.tiles) {
          const payload: UnifyTile = {
            tileId,
            playerId,
            unificationId,
            ...(realm.coast.has(tileId) ? { claimAs: name } : {}),
          }
          messages.push({ topic: TERRITORY_TOPICS.unifyTile, payload })
        }
      }
      await deps.nobility.save(playerId, version, decision.events, messages)
      const rank = rankOfSites(currentNobility(state, realm.world).sites, civ)
      return { ok: true, rank }
    })
    if (result.ok) await dispatch?.()
    return result
  }

  /** Terre d'un bourg conquis : elle passe au vainqueur, si le vaincu la tient encore. */
  function transferTile({ tileId, transferId, from, to, toName, site }: TransferTile) {
    const g = scopeOf(from)
    return withOptimisticRetry(async () => {
      const { state, version } = await g.load(tileId)
      const decision = decide(
        state,
        { type: 'Transfer', transferId, from, to, toName, ...(site ? { site } : {}) },
        clock(),
        rules,
      )
      if (!decision.ok || decision.events.length === 0) return
      const map = await g.world()
      const messages = decision.events.flatMap((event) => messagesOf(map, tileId, event))
      await g.save(tileId, version, decision.events, messages)
    })
  }

  /** Unification d'une case, demandée par celle du territoire : la garnison disparaît. */
  function unifyTile({ tileId, playerId, unificationId, claimAs, site }: UnifyTile) {
    const g = scopeOf(playerId)
    return withOptimisticRetry(async () => {
      const { state, version } = await g.load(tileId)
      const decision = decide(
        state,
        {
          type: 'Unify',
          playerId,
          unificationId,
          ...(claimAs !== undefined ? { claimAs } : {}),
          ...(site ? { site } : {}),
        },
        clock(),
        rules,
      )
      // Une case perdue entre-temps n'est pas unifiée : elle reste à prendre.
      if (!decision.ok || decision.events.length === 0) return
      const map = await g.world()
      const messages = decision.events.flatMap((event) => messagesOf(map, tileId, event))
      await g.save(tileId, version, decision.events, messages)
    })
  }

  /** Détail d'une case : la garnison n'est détaillée que pour son propriétaire. */
  /** Vrai si le joueur voit le détail des troupes ennemies. */
  const canSpy = async (playerId: string) => (spies ? spies(playerId).catch(() => false) : false)

  async function detail(playerId: string, tileId: string): Promise<TileDetail | null> {
    const g = scopeOf(playerId)
    if (!hexOf(tileId)) return null
    const { state } = await g.load(tileId)
    if (!state.owner) return null
    const mine = state.owner.id === playerId
    const sees = mine || (await canSpy(playerId))
    return {
      tileId,
      ownerId: state.owner.id,
      ownerName: state.owner.name,
      garrison: headcount(state.garrison),
      unified: state.unified === true,
      units: sees ? state.garrison : null,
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
    unification,
    unify,
    decisions,
    unifyRealm,
    recallGarrisons,
    unifyTile,
    conquer,
    transferTile,
    repairConquest,
    /** Carte du territoire de la partie d'un joueur. */
    /** Carte du territoire de la partie du joueur : cases tenues et armées en route. */
    map: async (playerId: string): Promise<TerritoryMap> => {
      const map = await scopeOf(playerId).map()
      // La composition d'une armée n'est montrée qu'à son seigneur, et aux espions.
      const sees = map.marches?.length ? await canSpy(playerId) : false
      return {
        ...map,
        marches: (map.marches ?? []).map((march) =>
          sees || march.playerId === playerId ? march : { ...march, detail: null },
        ),
      }
    },
  }
}

export type TerritoryService = ReturnType<typeof createTerritoryService>
