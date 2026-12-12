import { gameOf } from '@/modules/games/contracts'
import {
  effectsOf,
  type Lifestyle,
  type TradeCity,
  type TradeRoute,
  tradeRoutes,
} from '@/modules/realm/contracts'
import {
  CLAIM_MS,
  CLAIM_PRESTIGE,
  type ClaimView,
  type CourtView,
  DEFAULT_TERMS,
  DEMAND_MS,
  DEMAND_PRESTIGE,
  DEMAND_RANK,
  DEMAND_SHARE,
  type DemandView,
  ENFORCE_SCORE,
  HUMILIATION_PRESTIGE,
  type ProfileView,
  SCORE_CONQUEST,
  SCORE_LOST,
  SCORE_RAID,
  TRUCE_MS,
  UNJUST_WAR_PRESTIGE,
  type VassalTerms,
  WAR_MS,
  WAR_PRESTIGE,
  type WarAction,
  type WarGoal,
  type WarOutcome,
  type WarView,
  WHITE_PEACE_PRESTIGE,
} from '../contracts'
import type { TreatyRecord, TreatyRepository } from './treaty-repository'

/** Ce que la Diplomatie sait d'un seigneur, demandé au Village. */
export interface LordProfile {
  name: string
  rank: number
  prestige: number
  lifestyle: Lifestyle | null
  capital: { site: string; name: string } | null
  boroughs: { site: string; name: string }[]
  /** Villes pour le commerce : capitale et colonies, leur port et leurs créneaux. */
  cities?: TradeCity[]
}

/** Ce que les règles féodales demandent au Village et aux Parties. */
export interface FeudalPort {
  /** Vrai si la partie suit les règles féodales (nouvelles parties). */
  feudalGame(game: string): Promise<boolean>
  profile(seat: string): Promise<LordProfile | null>
  /** Prestige accordé ou dépensé ; faux si strict et insuffisant. */
  adjust(
    seat: string,
    change: { prestige?: number; piety?: number },
    reason: string,
    strict?: boolean,
  ): Promise<boolean>
  /** Un bourg passe d'un seigneur à l'autre ; faux si le vaincu ne le tient plus. */
  cede(from: string, to: string, site: string): Promise<boolean>
  /** Part des ressources d'un seigneur versée à un autre. */
  tribute(from: string, to: string, share: number): Promise<Partial<Record<string, number>>>
  /** Graine de la carte d'une partie. */
  seedOf?(game: string): Promise<number | null>
  /** Annonce au Village les routes commerciales d'un seigneur. */
  setTradeRoutes?(seat: string, routes: TradeRoute[]): Promise<void>
}

export interface ClaimRecord {
  id: string
  gameId: string
  seat: string
  target: string
  site: string
  siteName: string
  readyAt: number
  used: boolean
}

export interface WarRecord {
  id: string
  gameId: string
  goal: WarGoal
  attacker: string
  defender: string
  attackers: string[]
  defenders: string[]
  site: string | null
  siteName: string | null
  claimId: string | null
  treatyId: string | null
  score: number
  battles: string[]
  peaceOffer: string | null
  startedAt: number
  endedAt: number | null
  outcome: WarOutcome | null
}

export interface DemandRecord {
  id: string
  gameId: string
  fromSeat: string
  toSeat: string
  at: number
  expiresAt: number
  status: 'pending' | 'paid' | 'refused'
}

/** Port de persistance des revendications, des guerres et des tributs exigés. */
export interface CourtRepository {
  claims(game: string): Promise<ClaimRecord[]>
  insertClaim(claim: ClaimRecord): Promise<void>
  updateClaim(id: string, patch: Partial<ClaimRecord>): Promise<void>
  wars(game: string): Promise<WarRecord[]>
  insertWar(war: WarRecord): Promise<void>
  updateWar(id: string, patch: Partial<WarRecord>): Promise<void>
  demands(game: string): Promise<DemandRecord[]>
  insertDemand(demand: DemandRecord): Promise<void>
  updateDemand(id: string, patch: Partial<DemandRecord>): Promise<void>
}

export type CourtError =
  | 'NOT_FEUDAL'
  | 'SELF'
  | 'LORD_NOT_FOUND'
  | 'SITE_NOT_FOUND'
  | 'ALREADY'
  | 'NOT_ENOUGH_PRESTIGE'
  | 'CLAIM_REQUIRED'
  | 'PEACE_TREATY'
  | 'TRUCE'
  | 'WAR_NOT_FOUND'
  | 'NOT_ALLOWED'
  | 'SCORE_TOO_LOW'
  | 'TITLE_REQUIRED'
  | 'NOT_WEAKER'
  | 'DEMAND_NOT_READY'
  | 'DEMAND_NOT_FOUND'
  | 'TOO_WEAK'
  | 'TREATY_NOT_FOUND'

type Result<T> = { ok: true; value: T } | { ok: false; error: { code: CourtError } }
const fail = (code: CourtError) => ({ ok: false as const, error: { code } })
const ok = <T>(value: T) => ({ ok: true as const, value })

const clamp = (score: number) => Math.max(-100, Math.min(100, score))
const sideOf = (war: WarRecord, seat: string) =>
  war.attackers.includes(seat) ? 'attackers' : war.defenders.includes(seat) ? 'defenders' : null
const opposed = (war: WarRecord, a: string, b: string) => {
  const sa = sideOf(war, a)
  const sb = sideOf(war, b)
  return sa !== null && sb !== null && sa !== sb
}

interface CourtDeps {
  treaties: TreatyRepository
  court: CourtRepository
  port: FeudalPort
  clock: () => number
  lords: (game: string) => Promise<{ seatId: string; name: string }[]>
  /** Annonce au Village le commerce et le parjure de ces seigneurs. */
  announce: (...seats: string[]) => Promise<void>
  /** Traités en vigueur d'un seigneur. */
  active: (seat: string) => Promise<TreatyRecord[]>
}

/**
 * Règles féodales de la Diplomatie : revendications, guerres déclarées (camps, score, paix),
 * tributs exigés, révoltes des vassaux, et trêves.
 */
export function createCourt({ treaties, court, port, clock, lords, announce, active }: CourtDeps) {
  const nameOf = async (game: string, seat: string) =>
    (await lords(game)).find((l) => l.seatId === seat)?.name ?? 'Seigneur inconnu'

  /** Guerres d'une partie ; celles dont le temps est écoulé se terminent par une paix blanche. */
  async function warsOf(game: string) {
    const now = clock()
    const all = await court.wars(game)
    for (const war of all) {
      if (war.endedAt === null && now >= war.startedAt + WAR_MS) {
        await end(war, 'white')
        war.endedAt = now
        war.outcome = 'white'
      }
    }
    return all
  }

  /** Tributs exigés d'une partie ; sans réponse à temps, ils valent un refus. */
  async function demandsOf(game: string) {
    const now = clock()
    const all = await court.demands(game)
    for (const demand of all) {
      if (demand.status === 'pending' && now >= demand.expiresAt) {
        await refuse(demand)
        demand.status = 'refused'
      }
    }
    return all
  }

  /** Vassaux et suzerain d'un seigneur, avec les clauses de leur contrat. */
  async function bonds(seat: string) {
    const vassalages = (await active(seat)).filter((t) => t.kind === 'vassalage')
    return {
      vassals: vassalages.filter((t) => t.fromSeat === seat),
      suzerain: vassalages.find((t) => t.toSeat === seat) ?? null,
    }
  }

  /** Camps d'une guerre : alliés complets, vassaux qui doivent l'ost, suzerain protecteur. */
  async function sides(attacker: string, defender: string) {
    const camp = async (leader: string, defending: boolean) => {
      const members = new Set([leader])
      for (const t of await active(leader)) {
        const other = t.fromSeat === leader ? t.toSeat : t.fromSeat
        if (t.kind === 'alliance' || (defending && t.kind === 'defense')) members.add(other)
      }
      const { vassals, suzerain } = await bonds(leader)
      for (const v of vassals) if ((v.terms ?? DEFAULT_TERMS).ost) members.add(v.toSeat)
      if (defending && suzerain && (suzerain.terms ?? DEFAULT_TERMS).protection) {
        members.add(suzerain.fromSeat)
      }
      return members
    }
    const attackers = await camp(attacker, false)
    const defenders = await camp(defender, true)
    // Un seigneur lié aux deux camps reste neutre ; les deux meneurs restent à leur place.
    for (const seat of [...attackers]) {
      if (defenders.has(seat) && seat !== attacker && seat !== defender) {
        attackers.delete(seat)
        defenders.delete(seat)
      }
    }
    attackers.delete(defender)
    defenders.delete(attacker)
    return { attackers: [...attackers], defenders: [...defenders] }
  }

  /** Trêve entre deux seigneurs : la fin de leur dernière guerre, plus TRUCE_MS. */
  async function truceUntil(a: string, b: string) {
    let until = 0
    for (const war of await court.wars(gameOf(a))) {
      if (war.endedAt === null) continue
      const leaders = [war.attacker, war.defender]
      if (leaders.includes(a) && leaders.includes(b))
        until = Math.max(until, war.endedAt + TRUCE_MS)
    }
    return until > clock() ? until : null
  }

  async function profiles(game: string): Promise<ProfileView[]> {
    const result: ProfileView[] = []
    for (const lord of await lords(game)) {
      const p = await port.profile(lord.seatId)
      if (!p) continue
      result.push({
        seatId: lord.seatId,
        rank: p.rank,
        prestige: p.prestige,
        boroughs: p.boroughs.length,
        sites: [
          ...(p.capital ? [{ ...p.capital, capital: true }] : []),
          ...p.boroughs.map((b) => ({ ...b, capital: false })),
        ],
      })
    }
    return result
  }

  /** Traités qui ouvrent le commerce entre deux seigneurs. */
  const OPEN_TREATIES = ['commerce', 'passage', 'alliance', 'vassalage']

  /** Routes commerciales de chaque seigneur d'une partie. */
  async function routesOf(game: string): Promise<Record<string, TradeRoute[]>> {
    const seed = port.seedOf ? await port.seedOf(game) : null
    if (seed === null) return {}
    const cities: TradeCity[] = []
    const lordsOf = await lords(game)
    const opened = new Set<string>()
    for (const lord of lordsOf) {
      const p = await port.profile(lord.seatId)
      cities.push(...(p?.cities ?? []))
      for (const t of await active(lord.seatId)) {
        if (OPEN_TREATIES.includes(t.kind)) opened.add([t.fromSeat, t.toSeat].sort().join('|'))
      }
    }
    return tradeRoutes(cities, (a, b) => opened.has([a, b].sort().join('|')), seed)
  }

  /** Recalcule les routes commerciales d'une partie, et les annonce au Village. */
  async function refreshTrade(game: string) {
    if (!port.setTradeRoutes || !(await port.feudalGame(game))) return
    const all = await routesOf(game)
    for (const lord of await lords(game)) {
      await port.setTradeRoutes(lord.seatId, all[lord.seatId] ?? [])
    }
  }

  /** Tableau féodal d'un seigneur ; null hors des règles féodales. */
  async function view(seat: string): Promise<CourtView | null> {
    const game = gameOf(seat)
    if (!(await port.feudalGame(game))) return null
    const now = clock()
    const name = async (id: string) => nameOf(game, id)
    const me = await port.profile(seat)
    const claims: ClaimView[] = []
    for (const c of await court.claims(game)) {
      if (c.seat !== seat && c.target !== seat) continue
      claims.push({
        id: c.id,
        seat: c.seat,
        target: c.target,
        targetName: await name(c.target),
        site: c.site,
        siteName: c.siteName,
        readyAt: c.readyAt,
        status: c.used ? 'used' : c.readyAt <= now ? 'ready' : 'forging',
      })
    }
    const wars: WarView[] = []
    const truces = new Map<string, number>()
    for (const w of (await warsOf(game)).sort((a, b) => b.startedAt - a.startedAt)) {
      if (!w.attackers.includes(seat) && !w.defenders.includes(seat)) continue
      if (w.endedAt !== null && now - w.endedAt > 3 * TRUCE_MS) continue
      wars.push({
        id: w.id,
        goal: w.goal,
        attacker: w.attacker,
        attackerName: await name(w.attacker),
        defender: w.defender,
        defenderName: await name(w.defender),
        site: w.site,
        siteName: w.siteName,
        attackers: w.attackers,
        defenders: w.defenders,
        score: w.score,
        startedAt: w.startedAt,
        endsAt: w.startedAt + WAR_MS,
        endedAt: w.endedAt,
        outcome: w.outcome,
        peaceOffer: w.peaceOffer,
      })
      const other = w.attacker === seat ? w.defender : w.defender === seat ? w.attacker : null
      if (other && w.endedAt !== null && w.endedAt + TRUCE_MS > now) {
        truces.set(other, Math.max(truces.get(other) ?? 0, w.endedAt + TRUCE_MS))
      }
    }
    const demands: DemandView[] = []
    let lastDemand = 0
    for (const d of (await demandsOf(game)).sort((a, b) => b.at - a.at)) {
      if (d.fromSeat !== seat && d.toSeat !== seat) continue
      if (d.fromSeat === seat) lastDemand = Math.max(lastDemand, d.at)
      if (d.status !== 'pending' && now - d.at > 3 * DEMAND_MS) continue
      demands.push({
        id: d.id,
        from: d.fromSeat,
        fromName: await name(d.fromSeat),
        to: d.toSeat,
        toName: await name(d.toSeat),
        at: d.at,
        expiresAt: d.expiresAt,
        status: d.status,
      })
    }
    const routes = (await routesOf(game))[seat] ?? []
    return {
      routes,
      tradeGold: Math.round(routes.reduce((sum, r) => sum + r.gold, 0) * 100) / 100,
      rank: me?.rank ?? 0,
      prestige: me?.prestige ?? 0,
      profiles: await profiles(game),
      claims,
      wars,
      demands,
      nextDemandAt: lastDemand + DEMAND_MS,
      truces: [...truces].map(([s, until]) => ({ seat: s, until })),
    }
  }

  /** Forge une revendication sur une ville d'un autre seigneur, contre du prestige. */
  async function forgeClaim(seat: string, target: string, site: string): Promise<Result<null>> {
    const game = gameOf(seat)
    if (!(await port.feudalGame(game))) return fail('NOT_FEUDAL')
    if (target === seat) return fail('SELF')
    if (gameOf(target) !== game) return fail('LORD_NOT_FOUND')
    const lord = await port.profile(target)
    if (!lord) return fail('LORD_NOT_FOUND')
    const place = [...(lord.capital ? [lord.capital] : []), ...lord.boroughs].find(
      (s) => s.site === site,
    )
    if (!place) return fail('SITE_NOT_FOUND')
    const mine = await court.claims(game)
    if (mine.some((c) => c.seat === seat && c.site === site && c.target === target && !c.used)) {
      return fail('ALREADY')
    }
    const me = await port.profile(seat)
    const paid = await port.adjust(
      seat,
      { prestige: -CLAIM_PRESTIGE },
      `Revendication sur ${place.name}`,
      true,
    )
    if (!paid) return fail('NOT_ENOUGH_PRESTIGE')
    // L'Intrigue forge ses revendications deux fois plus vite.
    const pace = effectsOf(me?.lifestyle ?? null).seesArmies ? 0.5 : 1
    await court.insertClaim({
      id: crypto.randomUUID(),
      gameId: game,
      seat,
      target,
      site,
      siteName: place.name,
      readyAt: clock() + Math.round(CLAIM_MS * pace),
      used: false,
    })
    return ok(null)
  }

  /** Déclare la guerre : une conquête demande une revendication prête ; le reste, du prestige. */
  async function declare(
    seat: string,
    target: string,
    goal: Exclude<WarGoal, 'independence'>,
    claimId?: string,
  ): Promise<Result<null>> {
    const game = gameOf(seat)
    if (!(await port.feudalGame(game))) return fail('NOT_FEUDAL')
    if (target === seat) return fail('SELF')
    if (gameOf(target) !== game || !(await port.profile(target))) return fail('LORD_NOT_FOUND')
    if ((await active(seat)).some((t) => binds(t, seat, target))) return fail('PEACE_TREATY')
    if (await truceUntil(seat, target)) return fail('TRUCE')
    const wars = await warsOf(game)
    if (wars.some((w) => w.endedAt === null && opposed(w, seat, target))) return fail('ALREADY')
    const now = clock()
    const claim = claimId
      ? (await court.claims(game)).find(
          (c) => c.id === claimId && c.seat === seat && c.target === target && !c.used,
        )
      : undefined
    if (claimId && (!claim || claim.readyAt > now)) return fail('CLAIM_REQUIRED')
    if (goal === 'conquest' && !claim) return fail('CLAIM_REQUIRED')
    if (!claim) {
      const paid = await port.adjust(
        seat,
        { prestige: -UNJUST_WAR_PRESTIGE },
        'Guerre sans revendication',
        true,
      )
      if (!paid) return fail('NOT_ENOUGH_PRESTIGE')
    }
    const { attackers, defenders } = await sides(seat, target)
    await court.insertWar({
      id: crypto.randomUUID(),
      gameId: game,
      goal,
      attacker: seat,
      defender: target,
      attackers,
      defenders,
      site: goal === 'conquest' ? (claim?.site ?? null) : null,
      siteName: goal === 'conquest' ? (claim?.siteName ?? null) : null,
      claimId: claim?.id ?? null,
      treatyId: null,
      score: 0,
      battles: [],
      peaceOffer: null,
      startedAt: now,
      endedAt: null,
      outcome: null,
    })
    return ok(null)
  }

  const binds = (t: TreatyRecord, a: string, b: string) =>
    ['non_aggression', 'defense', 'alliance', 'vassalage'].includes(t.kind) &&
    ((t.fromSeat === a && t.toSeat === b) || (t.fromSeat === b && t.toSeat === a))

  /** Termine une guerre : son but s'applique au vainqueur, le prestige change de mains. */
  async function end(war: WarRecord, outcome: WarOutcome, achieved = false) {
    const now = clock()
    await court.updateWar(war.id, { endedAt: now, outcome, peaceOffer: null })
    const { attacker, defender } = war
    const label = `Guerre contre ${await nameOf(war.gameId, outcome === 'victory' ? defender : attacker)}`
    if (outcome === 'white') {
      await port.adjust(attacker, { prestige: -WHITE_PEACE_PRESTIGE }, 'Paix blanche')
      if (war.goal === 'independence' && war.treatyId) {
        await treaties.update(war.treatyId, { status: 'active' })
        await announce(attacker, defender)
      }
      return
    }
    const winner = outcome === 'victory' ? attacker : defender
    const loser = outcome === 'victory' ? defender : attacker
    const stake =
      war.goal === 'humiliate' && outcome === 'victory' ? HUMILIATION_PRESTIGE : WAR_PRESTIGE
    await port.adjust(winner, { prestige: stake }, `Victoire : ${label}`)
    await port.adjust(loser, { prestige: -stake }, `Défaite : ${label}`)
    if (outcome === 'defeat') {
      // Le vassal vaincu reste vassal.
      if (war.goal === 'independence' && war.treatyId) {
        await treaties.update(war.treatyId, { status: 'active' })
        await announce(attacker, defender)
      }
      return
    }
    if (war.claimId) await court.updateClaim(war.claimId, { used: true })
    // But déjà atteint par les armes : rien de plus à céder.
    if (achieved) return
    switch (war.goal) {
      case 'conquest': {
        const lord = await port.profile(defender)
        const borough = lord?.boroughs.some((b) => b.site === war.site)
        if (borough && war.site) await port.cede(defender, attacker, war.site)
        else if (lord?.capital?.site === war.site) await vassalize(attacker, defender)
        return
      }
      case 'vassalize':
        await vassalize(attacker, defender)
        return
      case 'independence':
        if (war.treatyId) {
          await treaties.update(war.treatyId, {
            status: 'broken',
            endedAt: now,
            brokenBy: attacker,
            perjury: false,
          })
          await announce(attacker, defender)
        }
        return
      default:
        return
    }
  }

  /** Le vaincu devient vassal du vainqueur : ses traités de vassalité antérieurs tombent. */
  async function vassalize(suzerain: string, vassal: string) {
    const now = clock()
    for (const t of await active(vassal)) {
      if (t.kind === 'vassalage' && t.toSeat === vassal) {
        await treaties.update(t.id, { status: 'cancelled', endedAt: now })
      }
    }
    await treaties.insert({
      id: crypto.randomUUID(),
      gameId: gameOf(vassal),
      kind: 'vassalage',
      fromSeat: suzerain,
      toSeat: vassal,
      status: 'active',
      proposedAt: now,
      startedAt: now,
      endedAt: null,
      brokenBy: null,
      perjury: false,
      lastTributeAt: null,
      terms: DEFAULT_TERMS,
    })
    await announce(suzerain, vassal)
  }

  /** Actions d'un meneur sur sa guerre : imposer la paix, capituler, proposer la paix blanche. */
  async function act(seat: string, id: string, action: WarAction): Promise<Result<null>> {
    const war = (await warsOf(gameOf(seat))).find((w) => w.id === id)
    if (!war || war.endedAt !== null) return fail('WAR_NOT_FOUND')
    const leader = war.attacker === seat ? 'attacker' : war.defender === seat ? 'defender' : null
    if (!leader) return fail('NOT_ALLOWED')
    const mine = leader === 'attacker' ? war.score : -war.score
    switch (action) {
      case 'enforce':
        if (mine < ENFORCE_SCORE) return fail('SCORE_TOO_LOW')
        await end(war, leader === 'attacker' ? 'victory' : 'defeat')
        return ok(null)
      case 'capitulate':
        await end(war, leader === 'attacker' ? 'defeat' : 'victory')
        return ok(null)
      case 'offer':
        await court.updateWar(war.id, { peaceOffer: seat })
        return ok(null)
      case 'withdraw':
        if (war.peaceOffer !== seat) return fail('NOT_ALLOWED')
        await court.updateWar(war.id, { peaceOffer: null })
        return ok(null)
      case 'accept':
        if (!war.peaceOffer || war.peaceOffer === seat) return fail('NOT_ALLOWED')
        await end(war, 'white')
        return ok(null)
    }
  }

  /** Un comte exige un tribut d'un seigneur plus faible. */
  async function demand(seat: string, target: string): Promise<Result<null>> {
    const game = gameOf(seat)
    if (!(await port.feudalGame(game))) return fail('NOT_FEUDAL')
    if (target === seat) return fail('SELF')
    const me = await port.profile(seat)
    const them = gameOf(target) === game ? await port.profile(target) : null
    if (!me || !them) return fail('LORD_NOT_FOUND')
    if (me.rank < DEMAND_RANK) return fail('TITLE_REQUIRED')
    if (them.rank >= me.rank) return fail('NOT_WEAKER')
    const now = clock()
    const all = await demandsOf(game)
    const last = Math.max(0, ...all.filter((d) => d.fromSeat === seat).map((d) => d.at))
    if (now < last + DEMAND_MS) return fail('DEMAND_NOT_READY')
    if (all.some((d) => d.status === 'pending' && d.fromSeat === seat && d.toSeat === target)) {
      return fail('ALREADY')
    }
    const paid = await port.adjust(
      seat,
      { prestige: -DEMAND_PRESTIGE },
      `Tribut exigé de ${await nameOf(game, target)}`,
      true,
    )
    if (!paid) return fail('NOT_ENOUGH_PRESTIGE')
    await court.insertDemand({
      id: crypto.randomUUID(),
      gameId: game,
      fromSeat: seat,
      toSeat: target,
      at: now,
      expiresAt: now + DEMAND_MS,
      status: 'pending',
    })
    return ok(null)
  }

  /** Tribut refusé : l'exigeant reçoit une revendication prête sur une ville du refusant. */
  async function refuse(d: DemandRecord) {
    await court.updateDemand(d.id, { status: 'refused' })
    const lord = await port.profile(d.toSeat)
    const place = lord?.boroughs[0] ?? lord?.capital
    if (!place) return
    await court.insertClaim({
      id: crypto.randomUUID(),
      gameId: d.gameId,
      seat: d.fromSeat,
      target: d.toSeat,
      site: place.site,
      siteName: place.name,
      readyAt: clock(),
      used: false,
    })
  }

  /** Le seigneur sommé paie le tribut, ou le refuse. */
  async function answerDemand(seat: string, id: string, pay: boolean): Promise<Result<unknown>> {
    const d = (await demandsOf(gameOf(seat))).find((x) => x.id === id)
    if (d?.status !== 'pending' || d.toSeat !== seat) return fail('DEMAND_NOT_FOUND')
    if (!pay) {
      await refuse(d)
      return ok({})
    }
    await court.updateDemand(d.id, { status: 'paid' })
    return ok(await port.tribute(d.toSeat, d.fromSeat, DEMAND_SHARE))
  }

  /** Le vassal qui tient au moins autant de bourgs que son suzerain se soulève. */
  async function canRevolt(treaty: TreatyRecord) {
    const vassal = await port.profile(treaty.toSeat)
    const suzerain = await port.profile(treaty.fromSeat)
    return !!vassal && !!suzerain && vassal.boroughs.length >= suzerain.boroughs.length
  }

  async function revolt(seat: string, treatyId: string): Promise<Result<null>> {
    const treaty = await treaties.get(treatyId)
    if (treaty?.status !== 'active' || treaty.kind !== 'vassalage') return fail('TREATY_NOT_FOUND')
    if (treaty.toSeat !== seat) return fail('NOT_ALLOWED')
    if (!(await port.feudalGame(gameOf(seat)))) return fail('NOT_FEUDAL')
    if (!(await canRevolt(treaty))) return fail('TOO_WEAK')
    await treaties.update(treaty.id, { status: 'contested' })
    await announce(treaty.fromSeat, treaty.toSeat)
    const { attackers, defenders } = await sides(seat, treaty.fromSeat)
    await court.insertWar({
      id: crypto.randomUUID(),
      gameId: gameOf(seat),
      goal: 'independence',
      attacker: seat,
      defender: treaty.fromSeat,
      attackers,
      defenders,
      site: null,
      siteName: null,
      claimId: null,
      treatyId: treaty.id,
      score: 0,
      battles: [],
      peaceOffer: null,
      startedAt: clock(),
      endedAt: null,
      outcome: null,
    })
    return ok(null)
  }

  /** Ce que le Village demande aux guerres. */
  const relations = {
    /** Prendre une ville demande, dans une partie féodale, une guerre déclarée. */
    async conquestAllowed(attacker: string, defender: string) {
      const game = gameOf(attacker)
      if (!(await port.feudalGame(game))) return true
      return (await warsOf(game)).some((w) => w.endedAt === null && opposed(w, attacker, defender))
    },
    /** Trêve en cours entre deux seigneurs. */
    async truce(a: string, b: string) {
      return (await truceUntil(a, b)) !== null
    },
    /** Bataille livrée : elle compte au score de chaque guerre qui oppose les deux seigneurs. */
    async battle(b: {
      raidId: string
      attacker: string
      defender: string
      attackerWon: boolean
      conquest: boolean
      site: string | null
    }) {
      const game = gameOf(b.attacker)
      if (!(await port.feudalGame(game))) return
      for (const war of await warsOf(game)) {
        if (war.endedAt !== null || !opposed(war, b.attacker, b.defender)) continue
        if (war.battles.includes(b.raidId)) continue
        const sign = sideOf(war, b.attacker) === 'attackers' ? 1 : -1
        const delta = b.attackerWon ? (b.conquest ? SCORE_CONQUEST : SCORE_RAID) : -SCORE_LOST
        const score = clamp(war.score + sign * delta)
        await court.updateWar(war.id, { score, battles: [...war.battles, b.raidId] })
        const updated = { ...war, score }
        // La ville visée prise par les armes : le but est atteint.
        const taken =
          b.attackerWon &&
          b.conquest &&
          sign === 1 &&
          war.goal === 'conquest' &&
          b.site !== null &&
          b.site === war.site
        if (taken) await end(updated, 'victory', true)
        else if (score >= 100) await end(updated, 'victory')
        else if (score <= -100) await end(updated, 'defeat')
      }
    },
  }

  return {
    view,
    refreshTrade,
    forgeClaim,
    declare,
    act,
    demand,
    answerDemand,
    revolt,
    canRevolt,
    relations,
    feudalGame: port.feudalGame,
  }
}

export type Court = ReturnType<typeof createCourt>
export const vassalTerms = (t: TreatyRecord): VassalTerms => t.terms ?? DEFAULT_TERMS
