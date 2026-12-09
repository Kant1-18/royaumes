import { FORGE_TOPICS, type ItemTransferRequest } from '@/modules/forge/contracts'
import {
  type Conquest,
  type ExpeditionMarch,
  TERRITORY_TOPICS,
  type WorldReset,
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
import type { Army, Unit } from '../domain/catalog'
import {
  type DomainError,
  decide,
  homeOf,
  type TransferCommand,
  toView,
  type VillageCommand,
  type VillageEvent,
  type VillageView,
} from '../domain/village'
import { addUnits, coordinatesOf, NO_ARMY, travelBetweenMs } from '../domain/war'
import { CONTINENT_SEED_BASE, chooseHome, hexOf, tileIdOf } from '../domain/world'
import type { VillageRepository } from './village-repository'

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
export function createVillageService(repo: VillageRepository, clock = () => Date.now()) {
  /**
   * Traite une commande : charger, décider, enregistrer, puis renvoyer la vue.
   * En cas de conflit d'écriture, l'ensemble du traitement est rejoué sur l'état à jour.
   */
  function execute(userId: string, command: VillageCommand): Promise<CommandResult> {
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
      return { ok: true, view: toView(updated.state, now) }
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
      return { ok: true, view: toView(updated.state, now) }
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
      // Village principal conquis : il devient un bourg du vainqueur, qui en prend le nom, et
      // ses bourgs tombent avec lui.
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
      return { ok: true, view: toView(updated.state, now) }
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
      return { ok: true, view: toView(updated.state, now) }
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
    return state.founded ? toView(state, clock()) : null
  }

  /**
   * Fonde le village d'un joueur, sur un emplacement libre choisi à l'écart des villages
   * existants. Un village déjà fondé est refusé par le domaine, sans changer de case.
   */
  async function foundVillage(userId: string, name: string): Promise<CommandResult> {
    const { world, seed } = await repo.world()
    const home = chooseHome(await repo.homes(), userId, seed) ?? undefined
    return execute(userId, { type: 'FoundVillage', name, home, world, seed })
  }

  /** Carte courante du royaume : son numéro et sa graine. */
  async function currentWorld() {
    const { world, seed } = await repo.world()
    return { world, seed }
  }

  /**
   * Tire une nouvelle carte, réservée aux administrateurs. Le Territoire en est averti par
   * un message, enregistré avec la carte : il libère toutes les cases et dissout leurs
   * garnisons. Chaque village est ensuite replacé sur la nouvelle carte, à l'écart des autres,
   * sans ses colonies ni ses terres ; ses bâtiments, son stock et son armée sont conservés.
   */
  async function regenerateWorld(
    // Toute nouvelle carte est une carte de continents, séparés par la mer.
    seed = CONTINENT_SEED_BASE + 1 + Math.floor(Math.random() * 1_000_000),
    /** Carte à remplacer : si une autre l'a déjà remplacée, rien n'est tiré une seconde fois. */
    expected?: number,
  ) {
    const current = await repo.world()
    if (expected !== undefined && current.world !== expected) return null
    const next = { world: current.world + 1, seed }
    const announce: WorldReset = next
    await repo.saveWorld(current.version, next, clock(), [
      { topic: TERRITORY_TOPICS.reset, payload: announce },
    ])
    // Chaque village quitte la carte : son joueur la rejoindra depuis l'onglet Carte.
    const players = await repo.players()
    for (const playerId of players) {
      const result = await execute(playerId, { type: 'RelocateVillage', ...next })
      if (!result.ok) throw new Error(`Village ${playerId} non replacé : ${result.error.code}`)
    }
    return { ...next, villages: players.length }
  }

  /**
   * Le joueur rejoint la partie en cours : son village reçoit un emplacement libre de la carte
   * courante, à l'écart des villages déjà placés.
   */
  async function joinWorld(userId: string): Promise<CommandResult> {
    const { seed } = await repo.world()
    const home = chooseHome(await repo.homes(), userId, seed) ?? coordinatesOf(userId)
    return execute(userId, { type: 'JoinWorld', home })
  }

  /** État du vote pour une nouvelle carte, vu par un joueur. */
  async function resetVote(userId: string) {
    const [{ voters }, players] = await Promise.all([repo.votes(), repo.players()])
    return {
      votes: voters.length,
      players: players.length,
      // Plus de la moitié des joueurs : la majorité stricte.
      needed: Math.floor(players.length / 2) + 1,
      mine: voters.includes(userId),
    }
  }

  /**
   * Vote (cast) pour une nouvelle carte, ou retire son vote. Le premier vote ouvre le scrutin ;
   * dès que plus de la moitié des joueurs ont voté, la carte est tirée et les votes s'effacent.
   * Null si le joueur n'a pas de village.
   */
  async function voteReset(userId: string, cast: boolean) {
    if (!(await repo.load(userId)).state.founded) return null
    const passed = await withOptimisticRetry(async () => {
      const [{ voters, version }, players, { world }] = await Promise.all([
        repo.votes(),
        repo.players(),
        repo.world(),
      ])
      const has = voters.includes(userId)
      if (has !== cast) await repo.saveVote(version, userId, cast, clock())
      const count = voters.length + (has === cast ? 0 : cast ? 1 : -1)
      return cast && count * 2 > players.length ? world : null
    })
    const reset = passed === null ? null : await regenerateWorld(undefined, passed)
    return { ...(await resetVote(userId)), reset: reset !== null }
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
      return { ok: true, view: toView(updated.state, now) }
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
      return { ok: true, view: toView(updated.state, now) }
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
      return { ok: true, view: toView(updated.state, now) }
    })
  }

  return {
    /** Oublie les états de village gardés en mémoire (après une réécriture du journal). */
    forget: () => repo.forget?.(),
    execute,
    foundVillage,
    joinWorld,
    resetVote,
    voteReset,
    sendSettler,
    sendGarrison,
    recallGarrison,
    currentWorld,
    regenerateWorld,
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
