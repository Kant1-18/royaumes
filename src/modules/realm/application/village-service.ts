import { FORGE_TOPICS, type ItemTransferRequest } from '@/modules/forge/contracts'
import { ARCHIVE_GAME, gameOf } from '@/modules/games/contracts'
import {
  type Conquest,
  type ExpeditionMarch,
  TERRITORY_TOPICS,
  type UnifyTile,
} from '@/modules/territory/contracts'
import { withOptimisticRetry } from '@/platform/event-store/retry'
import type { NewMessage } from '@/platform/outbox/outbox'
import {
  type ExpeditionRecallRequest,
  equipmentTransferId,
  type GarrisonArrivedRequest,
  type RaidRequest,
  type RaidReturnRequest,
  REALM_TOPICS,
  type SettlementRequest,
  type SiteUnifiedRequest,
  type TerritoryReportRequest,
  type TileUpdateRequest,
  type TransferResult,
  type UnitsReturnRequest,
} from '../contracts'
import { type Army, type Lifestyle, randomStyle, type Stock, type Unit } from '../domain/catalog'
import { FOUNDING_GROUNDS } from '../domain/civ'
import { type TradeCity, type TradeRoute, tradeSlots } from '../domain/trade'
import {
  type DomainError,
  decide,
  homeOf,
  type TransferCommand,
  toView,
  traits,
  type VillageCommand,
  type VillageEvent,
  type VillageState,
  type VillageView,
} from '../domain/village'
import { addUnits, coordinatesOf, NO_ARMY, travelBetweenMs } from '../domain/war'
import {
  chooseHome,
  type Hex,
  hexDistance,
  hexesWithin,
  hexOf,
  TERRITORY_SPACINGS,
  tileIdOf,
  VILLAGE_SPACINGS,
} from '../domain/world'

/**
 * Villes d'un seigneur pour le commerce : sa capitale et ses colonies ; chacune a un port si
 * un aménagement de port se rattache à elle (le lieu le plus proche).
 */
function tradeCitiesOf(seat: string, state: VillageState): TradeCity[] {
  if (state.unplaced || !state.home) return []
  const places = [
    { site: tileIdOf(state.home), name: state.name, capital: true },
    ...Object.values(state.colonies).map((c) => ({ site: c.tileId, name: c.name, capital: false })),
  ]
  const nearest = (tileId: string) => {
    const at = hexOf(tileId)
    let best: string | null = null
    let distance = Number.POSITIVE_INFINITY
    for (const place of places) {
      const there = hexOf(place.site)
      const d = at && there ? hexDistance(at, there) : Number.POSITIVE_INFINITY
      if (d < distance) {
        distance = d
        best = place.site
      }
    }
    return best
  }
  const harbors = Object.entries(state.improvements ?? {})
    .filter(([, i]) => i.building === 'harbor' && i.level > 0)
    .map(([tileId]) => nearest(tileId))
  const era = state.era ?? 0
  return places.map((place) => {
    const coastal = harbors.includes(place.site)
    return { seat, ...place, coastal, slots: tradeSlots(coastal, era) }
  })
}

/**
 * Écarts d'un nouveau village : dans une partie, comptés depuis le territoire des seigneurs ;
 * dans l'ancienne partie, ceux d'origine, depuis les villages.
 */
const spacingsOf = (game: string) => (game === ARCHIVE_GAME ? VILLAGE_SPACINGS : TERRITORY_SPACINGS)

import type { VillageRepository } from './village-repository'

/** Facteur d'attaque d'une armée qui part, d'après le mode de vie de son joueur. */
const might = (state: VillageState) => {
  const { attack } = traits(state)
  return attack === 1 ? {} : { might: attack }
}

/** Traités entre seigneurs, tels que le Village en a besoin. */
export interface Relations {
  /** Vrai si un traité interdit à attacker d'attaquer defender. */
  forbidsAttack(attacker: string, defender: string): Promise<boolean>
  /** Alliés qui défendent un seigneur : chacun majore la défense de son village. */
  defenders(seat: string): Promise<number>
  /**
   * Règles féodales : faux si la conquête d'une ville de defender demande une guerre déclarée
   * que attacker ne mène pas.
   */
  conquestAllowed?(attacker: string, defender: string): Promise<boolean>
  /** Bataille livrée entre deux seigneurs : elle compte au score de leur guerre. */
  battle?(battle: {
    raidId: string
    attacker: string
    defender: string
    attackerWon: boolean
    conquest: boolean
    site: string | null
  }): Promise<void>
}

const NO_RELATIONS: Relations = {
  forbidsAttack: async () => false,
  defenders: async () => 0,
}

/** Résultat d'une commande : la vue mise à jour, ou l'erreur métier. */
export type CommandResult = { ok: true; view: VillageView } | { ok: false; error: DomainError }

/** Réponse correspondant à l'événement d'un mouvement de ressources ; null pour un autre événement. */
function resultOf(event: VillageEvent): TransferResult | null {
  switch (event.type) {
    case 'ResourcesWithdrawn':
      return { transferId: event.data.transferId, outcome: 'withdrawn' }
    case 'WithdrawalRefused':
      return { transferId: event.data.transferId, outcome: 'refused', missing: event.data.missing }
    case 'ResourcesDeposited':
      return { transferId: event.data.transferId, outcome: 'deposited' }
    default:
      return null
  }
}

/**
 * Service applicatif du Village : orchestre le domaine et la persistance.
 * Il reçoit ses dépendances en paramètre : le port de persistance et l'horloge.
 */
export function createVillageService(
  repo: VillageRepository,
  clock = () => Date.now(),
  /** Graine de la carte d'une partie, fournie par le module Parties. */
  seedOf: (game: string) => Promise<number | null> = async () => null,
  /** Traités entre seigneurs, fournis par la Diplomatie. */
  relations: Relations = NO_RELATIONS,
  /** Victoires d'une partie, fournies par le module Parties ; null si elle est inconnue. */
  victoriesOf: (game: string) => Promise<readonly string[] | null> = async () => null,
  /** Terres tenues d'une partie, et leur seigneur, fournies par le Territoire. */
  landsOf: (game: string) => Promise<{ tileId: string; ownerId: string }[]> = async () => [],
) {
  /**
   * Cases à tenir à l'écart d'un nouveau village : les lieux des seigneurs (capitales,
   * colonies) et toutes leurs terres, hors celles du joueur lui-même.
   */
  async function occupiedOf(game: string, userId: string): Promise<Hex[]> {
    const places = await repo.homes(game)
    if (game === ARCHIVE_GAME) return places
    const lands = (await landsOf(game))
      .filter((tile) => tile.ownerId !== userId)
      .map((tile) => hexOf(tile.tileId))
      .filter((hex): hex is Hex => hex !== null)
    return [...places, ...lands]
  }

  // Victoires de chaque partie, relues au plus une fois par minute.
  const victories = new Map<string, { at: number; list: readonly string[] | null }>()
  async function activeVictories(userId: string) {
    const game = gameOf(userId)
    const known = victories.get(game)
    const now = clock()
    if (known && now - known.at < 60_000) return known.list
    const list = await victoriesOf(game)
    victories.set(game, { at: now, list })
    return list
  }

  /** Décisions qui mènent à une victoire, et la victoire qu'elles demandent. */
  const VICTORY_DECISIONS: Record<string, string> = {
    grand_project: 'science',
    holy_city: 'religion',
  }

  /** Vue présentée au joueur : sans les décisions d'une victoire qui ne compte pas. */
  async function present(userId: string, view: VillageView): Promise<VillageView> {
    const list = await activeVictories(userId)
    if (!list) return view
    return {
      ...view,
      decisions: view.decisions.filter(
        (d) => !VICTORY_DECISIONS[d.id] || list.includes(VICTORY_DECISIONS[d.id] as string),
      ),
    }
  }

  /**
   * Traite une commande : charger, décider, enregistrer, puis renvoyer la vue.
   * En cas de conflit d'écriture, l'ensemble du traitement est rejoué sur l'état à jour.
   */
  async function execute(userId: string, command: VillageCommand): Promise<CommandResult> {
    // Une décision de victoire ne se prend que si sa victoire compte dans la partie.
    if (command.type === 'TakeDecision' && VICTORY_DECISIONS[command.decision]) {
      const list = await activeVictories(userId)
      if (list && !list.includes(VICTORY_DECISIONS[command.decision] as string)) {
        return { ok: false, error: { code: 'VICTORY_INACTIVE' } }
      }
    }
    return withOptimisticRetry(async () => {
      // 1. Charger l'état courant et sa version.
      const { state, version } = await repo.load(userId)

      // 2. Lire l'horloge une seule fois : la décision et la vue portent sur le même instant.
      const now = clock()

      // 3. Demander la décision au domaine. Un refus est renvoyé tel quel.
      const decision = decide(state, command, now)
      if (!decision.ok) return decision

      // 4. Enregistrer les événements produits, à la suite de la version lue.
      //    Un conflit lève une ConcurrencyError, et provoque un nouvel essai.
      await repo.save(userId, version, decision.events)

      // 5. Renvoyer la vue de l'état obtenu.
      const updated = await repo.load(userId)
      return { ok: true, view: await present(userId, toView(updated.state, now)) }
    })
  }

  /**
   * Traite un mouvement de ressources demandé par un autre module. La réponse éventuelle
   * est enregistrée dans la boîte d'envoi, au sujet replyTo, dans la même transaction que
   * l'événement du mouvement. Un mouvement déjà traité ne produit ni événement ni réponse :
   * la réponse a été enregistrée la première fois, en même temps que l'événement.
   * Une erreur métier est une anomalie, et non un refus : elle est levée, et le message
   * sera retenté puis, à défaut, abandonné.
   */
  function transfer(userId: string, command: TransferCommand, replyTo?: string) {
    return withOptimisticRetry(async () => {
      const { state, version } = await repo.load(userId)
      const decision = decide(state, command, clock())
      if (!decision.ok) {
        throw new Error(`Mouvement ${command.transferId} impossible : ${decision.error.code}`)
      }
      const messages: NewMessage[] = []
      for (const event of decision.events) {
        const result = resultOf(event)
        if (result && replyTo) messages.push({ topic: replyTo, payload: { ...result } })
      }
      await repo.save(userId, version, decision.events, messages)
    })
  }

  /**
   * Lance une attaque. La cible est lue avant la décision : son existence et son nom sont
   * transmis au domaine. L'arrivée de l'armée est un message différé de la durée du trajet,
   * enregistré avec l'événement du départ : il sera remis au village visé, qui livrera la
   * bataille.
   */
  function launchRaid(
    userId: string,
    targetId: string,
    units: Partial<Army>,
    path?: string[],
    site?: string,
    conquest = false,
  ) {
    return withOptimisticRetry(async (): Promise<CommandResult> => {
      // Un raid ne vise qu'un village de la même partie.
      if (gameOf(targetId) !== gameOf(userId)) {
        return { ok: false as const, error: { code: 'TARGET_NOT_FOUND' as const } }
      }
      if (await relations.forbidsAttack(userId, targetId)) {
        return { ok: false as const, error: { code: 'TREATY' as const } }
      }
      if (conquest && relations.conquestAllowed) {
        if (!(await relations.conquestAllowed(userId, targetId))) {
          return { ok: false as const, error: { code: 'WAR_REQUIRED' as const } }
        }
      }
      const target = await repo.load(targetId)
      const { state, version } = await repo.load(userId)
      const now = clock()
      // Un bourg s'attaque comme un village : sa case, et son nom à côté de celui du village.
      const borough = site
        ? Object.values(target.state.colonies).find((c) => c.tileId === site && c.borough)
        : undefined
      const boroughHome = borough ? hexOf(borough.tileId) : null
      // Un village qui n'a pas rejoint la carte courante ne s'attaque pas.
      const targetName =
        !target.state.founded || target.state.unplaced
          ? null
          : site
            ? borough
              ? `${borough.name} (${target.state.name})`
              : null
            : target.state.name
      const decision = decide(
        state,
        {
          type: 'LaunchRaid',
          raidId: crypto.randomUUID(),
          attackerId: userId,
          targetId,
          targetName,
          targetHome: boroughHome ?? homeOf(target.state, targetId),
          units,
          path,
          ...(borough ? { site: borough.tileId } : {}),
          ...(conquest ? { conquest } : {}),
        },
        now,
      )
      if (!decision.ok) return decision
      const messages: NewMessage[] = []
      for (const event of decision.events) {
        if (event.type !== 'RaidLaunched') continue
        // Le raid marche sur la carte comme une expédition : le Territoire fait avancer l'armée,
        // et remet le raid au village visé quand elle l'atteint.
        const steps = event.data.path ?? [
          event.data.site ?? tileIdOf(homeOf(target.state, targetId)),
        ]
        const payload: ExpeditionMarch = {
          expeditionId: event.data.raidId,
          playerId: userId,
          playerName: state.name,
          ...might(state),
          tileId: steps.at(-1) as string,
          units: event.data.units,
          world: state.world,
          returnTo: event.data.from ?? tileIdOf(homeOf(state, userId)),
          path: steps,
          stepMs: event.data.stepMs ?? event.data.arrivesAt - now,
          startedAt: now,
          raid: {
            defenderId: targetId,
            ...(event.data.site ? { site: event.data.site } : {}),
            ...(event.data.conquest ? { conquest: true } : {}),
          },
        }
        messages.push({ topic: TERRITORY_TOPICS.march, payload })
      }
      await repo.save(userId, version, decision.events, messages)
      const updated = await repo.load(userId)
      return { ok: true, view: await present(userId, toView(updated.state, now)) }
    })
  }

  /**
   * Livre la bataille d'une armée arrivée au village visé. Le retour des survivants est un
   * message différé de la durée du trajet, enregistré avec l'événement de la bataille.
   */
  function defend(request: RaidRequest) {
    return withOptimisticRetry(async () => {
      const { state, version } = await repo.load(request.defenderId)
      const attacker = await repo.load(request.attackerId)
      const decision = decide(
        state,
        {
          type: 'DefendRaid',
          raidId: request.raidId,
          attackerId: request.attackerId,
          attackerName: request.attackerName,
          units: request.units,
          ...(attacker.state.lifestyle ? { attackerLifestyle: attacker.state.lifestyle } : {}),
          attackerMight: traits(attacker.state).attack,
          attackerLoot: traits(attacker.state).loot,
          allies: await relations.defenders(request.defenderId),
          ...(request.site ? { site: request.site } : {}),
          ...(request.conquest ? { conquest: true } : {}),
          homeTile: tileIdOf(homeOf(state, request.defenderId)),
        },
        clock(),
      )
      if (!decision.ok) {
        throw new Error(`Attaque ${request.raidId} impossible : ${decision.error.code}`)
      }
      const messages: NewMessage[] = []
      // Bourg conquis : il passe à l'attaquant, avec ses terres et son titre.
      const lost = decision.events.flatMap((event) =>
        event.type === 'ColonyLost' ? [state.colonies[event.data.colonyId]] : [],
      )
      const borough = lost[0]
      // Village principal conquis : il devient un bourg du vainqueur, qui en prend le nom ; les
      // bourgs du vaincu lui restent (seules les conquêtes anciennes les emportaient).
      const fallen = decision.events.find((event) => event.type === 'VillageConquered')
      const colony =
        fallen?.type === 'VillageConquered'
          ? { tileId: fallen.data.site, name: state.name }
          : borough
      const boroughs = fallen
        ? lost.flatMap((c) => (c ? [{ site: c.tileId, name: c.name }] : []))
        : []
      const conquest = (site: string, village: boolean, suffix = ''): NewMessage => {
        const payload: Conquest = {
          conquestId: `${request.raidId}${suffix}`,
          site,
          from: request.defenderId,
          to: request.attackerId,
          toName: request.attackerName,
          ...(village ? { village: true } : {}),
        }
        return { topic: TERRITORY_TOPICS.conquest, payload }
      }
      // Le village d'abord : toutes les terres passent ; puis chaque bourg, avec son titre.
      if (colony) messages.push(conquest(colony.tileId, !!fallen))
      for (const b of boroughs) messages.push(conquest(b.site, false, `:${b.site}`))
      for (const event of decision.events) {
        if (event.type !== 'RaidDefended') continue
        const { data } = event
        const payload: RaidReturnRequest = {
          raidId: data.raidId,
          attackerId: data.attackerId,
          defenderId: request.defenderId,
          defenderName: state.name,
          outcome: data.victory ? 'victory' : 'defeat',
          survivors: addUnits({ ...NO_ARMY, ...data.attackers }, data.attackerLosses, -1),
          attackerLosses: data.attackerLosses,
          defenderLosses: data.defenderLosses,
          loot: data.loot,
          ...(colony
            ? {
                conquered: {
                  site: colony.tileId,
                  name: colony.name,
                  ...(boroughs.length > 0 ? { boroughs } : {}),
                },
              }
            : {}),
        }
        // Les survivants refont le chemin de l'aller ; un raid ancien rentre en ligne droite.
        // Les conquérants restent au bourg : la nouvelle est aussitôt connue.
        const back = colony
          ? 0
          : (request.returnMs ??
            travelBetweenMs(
              data.attackers,
              homeOf(state, request.defenderId),
              homeOf(attacker.state, request.attackerId),
            ))
        messages.push({ topic: REALM_TOPICS.raidReturn, payload, delayMs: back })
      }
      await repo.save(request.defenderId, version, decision.events, messages)
      // Règles féodales : la bataille compte au score de la guerre des deux seigneurs.
      const fought = decision.events.find((event) => event.type === 'RaidDefended')
      if (fought?.type === 'RaidDefended' && relations.battle) {
        await relations.battle({
          raidId: request.raidId,
          attacker: request.attackerId,
          defender: request.defenderId,
          attackerWon: fought.data.victory,
          conquest: fought.data.conquest === true,
          site:
            fought.data.site ??
            (fought.data.conquest ? tileIdOf(homeOf(state, request.defenderId)) : null),
        })
      }
    })
  }

  /** Enregistre le retour d'une armée à son village, avec ses survivants et son butin. */
  function returnRaid(request: RaidReturnRequest) {
    return withOptimisticRetry(async () => {
      const { state, version } = await repo.load(request.attackerId)
      const { attackerId: _attacker, ...data } = request
      const decision = decide(state, { type: 'ReturnRaid', ...data }, clock())
      if (!decision.ok) {
        throw new Error(`Retour ${request.raidId} impossible : ${decision.error.code}`)
      }
      await repo.save(request.attackerId, version, decision.events)
    })
  }

  /**
   * Entraîne un lot d'unités. Pour une unité d'élite, le retrait de ses objets forgés est
   * demandé à la Forge par un message, enregistré avec le paiement du lot : la Forge répond
   * au sujet equipmentResult, et le lot entre alors à la caserne, ou son coût est rendu.
   */
  function train(userId: string, unit: Unit, count: number, instant = false) {
    return withOptimisticRetry(async (): Promise<CommandResult> => {
      const { state, version } = await repo.load(userId)
      const now = clock()
      const command = {
        type: 'TrainUnits',
        unit,
        count,
        batchId: crypto.randomUUID(),
        ...(instant ? { instant } : {}),
      } as const
      const decision = decide(state, command, now)
      if (!decision.ok) return decision
      const messages: NewMessage[] = []
      for (const event of decision.events) {
        if (event.type !== 'EquipmentRequested') continue
        const payload: ItemTransferRequest = {
          transferId: equipmentTransferId(userId, event.data.batchId),
          playerId: userId,
          items: { [event.data.equipment]: event.data.count },
          replyTo: REALM_TOPICS.equipmentResult,
        }
        messages.push({ topic: FORGE_TOPICS.withdrawItems, payload })
      }
      await repo.save(userId, version, decision.events, messages)
      const updated = await repo.load(userId)
      return { ok: true, view: await present(userId, toView(updated.state, now)) }
    })
  }

  /** Enregistre la réponse de la Forge à la demande d'équipement d'un lot. */
  function equip(
    userId: string,
    batchId: string,
    outcome: 'withdrawn' | 'refused',
    missing?: number,
  ) {
    return withOptimisticRetry(async () => {
      const { state, version } = await repo.load(userId)
      const decision = decide(
        state,
        { type: 'RecordEquipment', batchId, outcome, missing },
        clock(),
      )
      if (!decision.ok) {
        throw new Error(`Équipement ${batchId} impossible : ${decision.error.code}`)
      }
      await repo.save(userId, version, decision.events)
    })
  }

  /**
   * Envoie une expédition vers une case de la carte. Son arrivée est un message différé de
   * la durée du trajet, adressé au Territoire, qui décidera de son sort.
   */
  function sendExpedition(userId: string, tileId: string, units: Partial<Army>, path?: string[]) {
    return withOptimisticRetry(async (): Promise<CommandResult> => {
      const { state, version } = await repo.load(userId)
      const now = clock()
      const decision = decide(
        state,
        {
          type: 'SendExpedition',
          expeditionId: crypto.randomUUID(),
          playerId: userId,
          tileId,
          units,
          path,
        },
        now,
      )
      if (!decision.ok) return decision
      const messages: NewMessage[] = []
      for (const event of decision.events) {
        if (event.type !== 'ExpeditionSent') continue
        // La marche est confiée au Territoire, qui fait avancer l'armée case par case.
        const payload: ExpeditionMarch = {
          expeditionId: event.data.expeditionId,
          playerId: userId,
          playerName: state.name,
          ...might(state),
          tileId,
          units: event.data.units,
          world: state.world,
          // Les troupes rentreront au lieu d'où elles sont parties : le village ou une colonie.
          returnTo: event.data.from ?? tileIdOf(homeOf(state, userId)),
          path: event.data.path ?? [tileId],
          stepMs: event.data.stepMs ?? event.data.arrivesAt - now,
          startedAt: now,
        }
        messages.push({ topic: TERRITORY_TOPICS.march, payload })
      }
      await repo.save(userId, version, decision.events, messages)
      const updated = await repo.load(userId)
      return { ok: true, view: await present(userId, toView(updated.state, now)) }
    })
  }

  /**
   * Enregistre un message du Territoire : une case gagnée ou perdue, un rapport de bataille,
   * ou le retour de troupes. Une erreur métier est une anomalie : elle est levée.
   */
  function fromTerritory(
    request:
      | TileUpdateRequest
      | TerritoryReportRequest
      | UnitsReturnRequest
      | ExpeditionRecallRequest
      | SiteUnifiedRequest
      | GarrisonArrivedRequest
      | SettlementRequest,
    kind: 'tile' | 'report' | 'return' | 'recall' | 'unify' | 'garrison' | 'settlement',
  ) {
    return withOptimisticRetry(async () => {
      const { playerId, ...data } = request
      const command: VillageCommand =
        kind === 'tile'
          ? { type: 'UpdateTile', ...(data as Omit<TileUpdateRequest, 'playerId'>) }
          : kind === 'report'
            ? {
                type: 'RecordTerritoryReport',
                ...(data as Omit<TerritoryReportRequest, 'playerId'>),
              }
            : kind === 'recall'
              ? { type: 'RecordRecall', ...(data as Omit<ExpeditionRecallRequest, 'playerId'>) }
              : kind === 'settlement'
                ? {
                    type: 'RecordSettlement',
                    ...(data as Omit<SettlementRequest, 'playerId'>),
                  }
                : kind === 'garrison'
                  ? {
                      type: 'RecordGarrison',
                      ...(data as Omit<GarrisonArrivedRequest, 'playerId'>),
                    }
                  : kind === 'unify'
                    ? {
                        type: 'RecordUnification',
                        ...(data as Omit<SiteUnifiedRequest, 'playerId'>),
                      }
                    : { type: 'ReturnUnits', ...(data as Omit<UnitsReturnRequest, 'playerId'>) }
      const { state, version } = await repo.load(playerId)
      const decision = decide(state, command, clock())
      if (!decision.ok) {
        throw new Error(`Message du Territoire impossible : ${decision.error.code}`)
      }
      await repo.save(playerId, version, decision.events)
    })
  }

  /** Renvoie la vue du village d'un joueur, ou null s'il n'en a pas encore fondé. */
  async function getView(userId: string): Promise<VillageView | null> {
    const { state } = await repo.load(userId)
    return state.founded ? present(userId, toView(state, clock())) : null
  }

  /**
   * Carte de la partie d'un joueur : celle de l'ancienne partie, ou la carte unique d'une partie,
   * tirée à sa création (numéro 1).
   */
  async function worldOf(userId: string) {
    const game = gameOf(userId)
    if (game === ARCHIVE_GAME) {
      const { world, seed } = await repo.world()
      return { game, world, seed }
    }
    return { game, world: 1, seed: (await seedOf(game)) ?? 0 }
  }

  /**
   * Fonde le village d'un joueur, sur un emplacement libre de la carte de sa partie, à l'écart
   * des villages qui y sont déjà. Un village déjà fondé est refusé par le domaine.
   */
  async function foundVillage(userId: string, name: string, lifestyle?: Lifestyle, civ = false) {
    const { game, world, seed } = await worldOf(userId)
    const home =
      chooseHome(await occupiedOf(game, userId), userId, seed, spacingsOf(game)) ?? undefined
    const command: VillageCommand = {
      type: 'FoundVillage',
      name,
      home,
      world,
      seed,
      ...(lifestyle ? { lifestyle } : {}),
      ...(civ ? { civ: true } : {}),
      // Chaque seigneur arrive avec son propre blason, tiré au sort.
      style: randomStyle(Math.random),
    }
    if (!civ || !home) return execute(userId, command)
    return withGrounds(userId, command, home, name)
  }

  /**
   * Règles des ères : la commande installe une capitale (fondation, ou village replacé après
   * sa chute), dont les cases à FOUNDING_GROUNDS sont unifiées aussitôt ; le Territoire les
   * revendique au nom du joueur, dans la même transaction.
   */
  function withGrounds(userId: string, command: VillageCommand, home: Hex, name: string) {
    return withOptimisticRetry(async (): Promise<CommandResult> => {
      const { state, version } = await repo.load(userId)
      const now = clock()
      const decision = decide(state, command, now)
      if (!decision.ok) return decision
      const site = tileIdOf(home)
      const messages: NewMessage[] = hexesWithin(home, FOUNDING_GROUNDS).map((hex) => {
        const payload: UnifyTile = {
          tileId: tileIdOf(hex),
          playerId: userId,
          unificationId: `fondation-${userId}-${site}`,
          claimAs: name,
          site,
        }
        return { topic: TERRITORY_TOPICS.unifyTile, payload }
      })
      await repo.save(userId, version, decision.events, messages)
      const updated = await repo.load(userId)
      return { ok: true, view: await present(userId, toView(updated.state, now)) }
    })
  }

  /** Carte de la partie du joueur : son numéro et sa graine. */
  async function currentWorld(userId: string) {
    const { world, seed } = await worldOf(userId)
    return { world, seed }
  }

  /**
   * Le joueur rejoint la carte de sa partie : son village reçoit un emplacement libre, à l'écart
   * des villages déjà placés (après une conquête de son village).
   */
  async function joinWorld(userId: string): Promise<CommandResult> {
    const { game, seed } = await worldOf(userId)
    const home =
      chooseHome(await occupiedOf(game, userId), userId, seed, spacingsOf(game)) ??
      coordinatesOf(userId)
    // Règles des ères : la capitale replacée reçoit, comme à sa fondation, ses terres unifiées.
    const { state } = await repo.load(userId)
    if (state.heldOnly) return withGrounds(userId, { type: 'JoinWorld', home }, home, state.name)
    return execute(userId, { type: 'JoinWorld', home })
  }

  /**
   * Envoie un colon fonder une colonie sur une case lointaine. Il marche sur la carte, escorté ;
   * à son arrivée, le Territoire vérifie qu'aucun autre seigneur n'est proche, puis la colonie
   * est fondée et l'escorte y reste en garnison.
   */
  function sendSettler(
    userId: string,
    tileId: string,
    name: string,
    units: Partial<Army>,
    path?: string[],
    withGold = false,
  ) {
    return withOptimisticRetry(async (): Promise<CommandResult> => {
      const { state, version } = await repo.load(userId)
      const now = clock()
      const decision = decide(
        state,
        {
          type: 'SendSettler',
          ...(withGold ? { withGold } : {}),
          expeditionId: crypto.randomUUID(),
          colonyId: crypto.randomUUID(),
          playerId: userId,
          tileId,
          name,
          units,
          path,
        },
        now,
      )
      if (!decision.ok) return decision
      const messages: NewMessage[] = []
      for (const event of decision.events) {
        if (event.type !== 'ExpeditionSent' || !event.data.settle) continue
        const { data } = event
        const payload: ExpeditionMarch = {
          expeditionId: data.expeditionId,
          playerId: userId,
          playerName: state.name,
          ...might(state),
          tileId,
          units: data.units,
          world: state.world,
          returnTo: data.from ?? tileIdOf(homeOf(state, userId)),
          path: data.path ?? [tileId],
          stepMs: data.stepMs ?? data.arrivesAt - now,
          startedAt: now,
          settle: data.settle,
        }
        messages.push({ topic: TERRITORY_TOPICS.march, payload })
      }
      await repo.save(userId, version, decision.events, messages)
      const updated = await repo.load(userId)
      return { ok: true, view: await present(userId, toView(updated.state, now)) }
    })
  }

  /**
   * Envoie des renforts à la garnison d'un bourg du joueur : ils marchent sur la carte, et le
   * Territoire les remet au bourg à leur arrivée.
   */
  function sendGarrison(userId: string, colonyId: string, units: Partial<Army>, path?: string[]) {
    return withOptimisticRetry(async (): Promise<CommandResult> => {
      const { state, version } = await repo.load(userId)
      const now = clock()
      const command = {
        type: 'SendGarrison',
        expeditionId: crypto.randomUUID(),
        playerId: userId,
        colonyId,
        units,
        path,
      } as const
      const decision = decide(state, command, now)
      if (!decision.ok) return decision
      const messages: NewMessage[] = []
      for (const event of decision.events) {
        if (event.type !== 'ExpeditionSent') continue
        const { data } = event
        const payload: ExpeditionMarch = {
          expeditionId: data.expeditionId,
          playerId: userId,
          playerName: state.name,
          ...might(state),
          tileId: data.tileId,
          units: data.units,
          world: state.world,
          returnTo: data.from ?? tileIdOf(homeOf(state, userId)),
          path: data.path ?? [data.tileId],
          stepMs: data.stepMs ?? data.arrivesAt - now,
          startedAt: now,
          garrison: true,
        }
        messages.push({ topic: TERRITORY_TOPICS.march, payload })
      }
      await repo.save(userId, version, decision.events, messages)
      const updated = await repo.load(userId)
      return { ok: true, view: await present(userId, toView(updated.state, now)) }
    })
  }

  /** Rappelle la garnison d'un bourg : elle rejoint aussitôt l'armée du village. */
  function recallGarrison(userId: string, colonyId: string) {
    return withOptimisticRetry(async (): Promise<CommandResult> => {
      const { state, version } = await repo.load(userId)
      const now = clock()
      const returnId = `garrison-${crypto.randomUUID()}`
      const decision = decide(state, { type: 'RecallGarrison', colonyId, returnId }, now)
      if (!decision.ok) return decision
      await repo.save(userId, version, decision.events)
      const updated = await repo.load(userId)
      return { ok: true, view: await present(userId, toView(updated.state, now)) }
    })
  }

  /**
   * Espionnage : l'armée présente au village d'un seigneur de la même partie. Réservé au mode
   * de vie Intrigue.
   */
  async function scout(userId: string, targetId: string) {
    if (gameOf(targetId) !== gameOf(userId) || targetId === userId) {
      return { ok: false as const, error: { code: 'TARGET_NOT_FOUND' as const } }
    }
    const { state } = await repo.load(userId)
    if (!traits(state).seesArmies) {
      return { ok: false as const, error: { code: 'NOT_ALLOWED' as const } }
    }
    const target = await repo.load(targetId)
    if (!target.state.founded) {
      return { ok: false as const, error: { code: 'TARGET_NOT_FOUND' as const } }
    }
    return { ok: true as const, army: target.state.army, wall: target.state.levels.wall }
  }

  /**
   * Tribut d'un vassal à son suzerain : une part de chaque ressource du vassal. Renvoie ce
   * qui a été versé.
   */
  async function tribute(vassalId: string, suzerainId: string, share: number) {
    const now = clock()
    const { state } = await repo.load(vassalId)
    if (!state.founded) return {}
    const { stock } = toView(state, now)
    const resources = Object.fromEntries(
      Object.entries(stock).map(([resource, amount]) => [resource, Math.floor(amount * share)]),
    ) as Partial<Stock>
    const transferId = `tribut-${crypto.randomUUID()}`
    await transfer(vassalId, { type: 'WithdrawResources', transferId, resources })
    await transfer(suzerainId, { type: 'DepositResources', transferId, resources })
    return resources
  }

  /** Battement féodal d'un seigneur : sécessions, événements aléatoires. */
  async function feudalTick(userId: string) {
    const rolls = Array.from({ length: 16 }, () => Math.random())
    return execute(userId, { type: 'FeudalTick', rolls, cardId: crypto.randomUUID() })
  }

  /**
   * Prestige ou piété accordés (positifs) ou dépensés (négatifs) par un autre module. Faux si
   * strict et que le seigneur n'en a pas assez.
   */
  async function adjustStanding(
    userId: string,
    change: { prestige?: number; piety?: number },
    reason: string,
    strict = false,
  ) {
    const result = await execute(userId, {
      type: 'AdjustStanding',
      ...change,
      reason,
      strict,
    })
    return result.ok
  }

  /** Ce que la Diplomatie sait d'un seigneur : titre, prestige, capitale et bourgs. */
  async function profile(userId: string) {
    const { state } = await repo.load(userId)
    if (!state.founded) return null
    const view = toView(state, clock())
    return {
      name: state.name,
      rank: state.rank ?? 0,
      prestige: view.feudal?.prestige ?? 0,
      piety: view.feudal?.piety ?? 0,
      lifestyle: state.lifestyle ?? null,
      capital:
        state.unplaced || !state.home ? null : { site: tileIdOf(state.home), name: state.name },
      boroughs: Object.values(state.colonies)
        .filter((c) => c.borough)
        .map((c) => ({ site: c.tileId, name: c.name })),
      era: state.era ?? 0,
      cities: tradeCitiesOf(userId, state),
    }
  }

  /** Routes commerciales du seigneur, recalculées par la Diplomatie. */
  async function setTradeRoutes(userId: string, routes: TradeRoute[]) {
    await execute(userId, { type: 'SetTradeRoutes', routes })
  }

  /**
   * Paix imposée : le bourg d'un seigneur passe au vainqueur, avec ses terres. Faux si le
   * vaincu ne tient plus ce bourg.
   */
  async function cede(fromId: string, toId: string, site: string) {
    const cessionId = `cession-${crypto.randomUUID()}`
    const winner = await repo.load(toId)
    let name: string | null = null
    const ceded = await withOptimisticRetry(async () => {
      const { state, version } = await repo.load(fromId)
      const decision = decide(state, { type: 'CedeBorough', site, to: toId }, clock())
      if (!decision.ok) return false
      const lost = decision.events.find((event) => event.type === 'ColonyLost')
      name = lost?.type === 'ColonyLost' ? (state.colonies[lost.data.colonyId]?.name ?? null) : null
      const payload: Conquest = {
        conquestId: cessionId,
        site,
        from: fromId,
        to: toId,
        toName: winner.state.name,
      }
      await repo.save(fromId, version, decision.events, [
        { topic: TERRITORY_TOPICS.conquest, payload },
      ])
      return true
    })
    if (!ceded) return false
    await execute(toId, { type: 'ReceiveBorough', cessionId, site, name: name ?? 'Bourg cédé' })
    return true
  }

  return {
    scout,
    tribute,
    feudalTick,
    adjustStanding,
    setTradeRoutes,
    profile,
    cede,
    /** Oublie les états de village gardés en mémoire (après une réécriture du journal). */
    forget: () => repo.forget?.(),
    execute,
    foundVillage,
    joinWorld,
    sendSettler,
    sendGarrison,
    recallGarrison,
    currentWorld,
    transfer,
    train,
    equip,
    launchRaid,
    defend,
    returnRaid,
    sendExpedition,
    fromTerritory,
    getView,
  }
}

/** Type du service, déduit de sa fabrique : utilisé par l'API du module. */
export type VillageService = ReturnType<typeof createVillageService>
