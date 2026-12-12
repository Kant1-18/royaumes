import { gameOf } from '@/modules/games/contracts'
import { effectsOf, type Lifestyle } from '@/modules/realm/contracts'
import {
  BASE_TREATIES,
  DEFAULT_TERMS,
  DEFENSE_TREATIES,
  type DiplomacyView,
  type LordView,
  PASSAGE_TREATIES,
  PEACE_TREATIES,
  PERJURY_MS,
  type ProposeTreatyInput,
  TREATY_MIN_MS,
  TRIBUTE_EVERY_MS,
  type TreatyView,
} from '../contracts'
import { type CourtRepository, createCourt, type FeudalPort, vassalTerms } from './court-service'
import type { TreatyRecord, TreatyRepository } from './treaty-repository'

export type { TreatyRecord, TreatyRepository } from './treaty-repository'

export interface DiplomacyDeps {
  clock?: () => number
  /** Seigneurs d'une partie, fournis par le module Parties. */
  lords: (game: string) => Promise<LordView[]>
  /** Annonce au Village le commerce et le parjure d'un seigneur. */
  setRelations?: (seat: string, trade: number, perjuredUntil: number | null) => Promise<void>
  /** Verse le tribut d'un vassal à son suzerain ; renvoie ce qui a été versé. */
  tribute?: (
    vassal: string,
    suzerain: string,
    share: number,
  ) => Promise<Partial<Record<string, number>>>
  /** Règles féodales : ce que la Diplomatie demande au Village et aux Parties. */
  feudal?: Omit<FeudalPort, 'tribute'>
}

export type DiplomacyError =
  | 'SELF'
  | 'LORD_NOT_FOUND'
  | 'PERJURED'
  | 'LIMIT'
  | 'ALREADY'
  | 'TREATY_NOT_FOUND'
  | 'NOT_ALLOWED'
  | 'TRIBUTE_NOT_READY'

type Result<T> = { ok: true; value: T } | { ok: false; error: { code: DiplomacyError } }
const fail = (code: DiplomacyError) => ({ ok: false as const, error: { code } })

/** L'autre partie d'un traité. */
const other = (t: TreatyRecord, seat: string) => (t.fromSeat === seat ? t.toSeat : t.fromSeat)
/** Vrai si le siège est l'une des deux parties du traité. */
const partyTo = (t: TreatyRecord, seat: string) => t.fromSeat === seat || t.toSeat === seat
const binds = (t: TreatyRecord, a: string, b: string) =>
  (t.fromSeat === a && t.toSeat === b) || (t.fromSeat === b && t.toSeat === a)

/**
 * Service de la Diplomatie : propositions, acceptations, refus, ruptures et tributs ; et les
 * questions que le Village et le Territoire lui posent (attaque interdite, passage, alliés).
 */
export function createDiplomacyService(
  repo: TreatyRepository,
  deps: DiplomacyDeps,
  courtRepo?: CourtRepository,
) {
  const clock = deps.clock ?? (() => Date.now())

  const active = async (seat: string) =>
    (await repo.involving(seat)).filter((t) => t.status === 'active')

  // Règles féodales : revendications, guerres, tributs exigés. Hors d'elles, rien ne change.
  const court =
    courtRepo && deps.feudal
      ? createCourt({
          treaties: repo,
          court: courtRepo,
          port: {
            ...deps.feudal,
            tribute: async (from, to, share) => (deps.tribute ? deps.tribute(from, to, share) : {}),
          },
          clock,
          lords: deps.lords,
          announce: (...seats) => announce(...seats),
          active,
        })
      : null

  async function lifestyleOf(seat: string): Promise<Lifestyle | null> {
    const lords = await deps.lords(gameOf(seat))
    return lords.find((l) => l.seatId === seat)?.lifestyle ?? null
  }

  /** Fin du parjure d'un seigneur : la plus tardive de ses ruptures anticipées. */
  async function perjuredUntil(seat: string, now = clock()): Promise<number | null> {
    const penalty = effectsOf(await lifestyleOf(seat)).breakPenalty
    let until = 0
    for (const t of await repo.involving(seat)) {
      if (t.perjury && t.brokenBy === seat && t.endedAt !== null) {
        until = Math.max(until, t.endedAt + Math.round(PERJURY_MS * penalty))
      }
    }
    return until > now ? until : null
  }

  async function limitOf(seat: string) {
    return BASE_TREATIES + effectsOf(await lifestyleOf(seat)).extraTreaties
  }

  const usedBy = async (seat: string) =>
    (await repo.involving(seat)).filter((t) => t.status === 'active' || t.status === 'proposed')
      .length

  /** Annonce au Village le commerce et le parjure de chaque seigneur touché. */
  async function announce(...seats: string[]) {
    if (!deps.setRelations) return
    for (const seat of seats) {
      const trade = (await active(seat)).filter((t) => t.kind === 'commerce').length
      await deps.setRelations(seat, trade, await perjuredUntil(seat))
    }
    // Un traité ouvre ou ferme le commerce : les routes commerciales sont recalculées.
    if (court && seats[0]) await court.refreshTrade(gameOf(seats[0]))
  }

  async function view(seat: string): Promise<DiplomacyView> {
    const now = clock()
    const lords = await deps.lords(gameOf(seat))
    const name = (id: string) => lords.find((l) => l.seatId === id)?.name ?? 'Seigneur inconnu'
    const records = (await repo.involving(seat)).sort((a, b) => b.proposedAt - a.proposedAt)
    const treaties: TreatyView[] = records.map((t) => ({
      id: t.id,
      kind: t.kind,
      from: t.fromSeat,
      fromName: name(t.fromSeat),
      to: t.toSeat,
      toName: name(t.toSeat),
      status: t.status,
      proposedAt: t.proposedAt,
      startedAt: t.startedAt,
      endedAt: t.endedAt,
      brokenBy: t.brokenBy,
      perjury: t.perjury,
      bindingUntil: t.startedAt === null ? null : t.startedAt + TREATY_MIN_MS,
      nextTributeAt:
        t.kind === 'vassalage' && t.status === 'active' && vassalTerms(t).tribute > 0
          ? Math.max(now, (t.lastTributeAt ?? 0) + TRIBUTE_EVERY_MS)
          : null,
      terms: t.kind === 'vassalage' ? vassalTerms(t) : null,
      canRevolt: false,
    }))
    if (court && (await court.feudalGame(gameOf(seat)))) {
      for (const t of treaties) {
        const record = records.find((r) => r.id === t.id)
        if (record && t.kind === 'vassalage' && t.status === 'active' && t.to === seat) {
          t.canRevolt = await court.canRevolt(record)
        }
      }
    }
    return {
      me: seat,
      lords,
      treaties,
      used: await usedBy(seat),
      limit: await limitOf(seat),
      perjuredUntil: await perjuredUntil(seat, now),
      court: court ? await court.view(seat) : null,
    }
  }

  async function propose(seat: string, input: ProposeTreatyInput): Promise<Result<TreatyView>> {
    if (input.to === seat) return fail('SELF')
    const game = gameOf(seat)
    if (gameOf(input.to) !== game) return fail('LORD_NOT_FOUND')
    const lords = await deps.lords(game)
    if (!lords.some((l) => l.seatId === input.to)) return fail('LORD_NOT_FOUND')
    if (await perjuredUntil(seat)) return fail('PERJURED')
    const mine = await repo.involving(seat)
    const pending = mine.filter(
      (t) =>
        (t.status === 'active' || t.status === 'proposed') &&
        binds(t, seat, input.to) &&
        t.kind === input.kind,
    )
    if (pending.length > 0) return fail('ALREADY')
    if ((await usedBy(seat)) >= (await limitOf(seat))) return fail('LIMIT')
    const treaty: TreatyRecord = {
      id: crypto.randomUUID(),
      gameId: game,
      kind: input.kind,
      fromSeat: seat,
      toSeat: input.to,
      status: 'proposed',
      proposedAt: clock(),
      startedAt: null,
      endedAt: null,
      brokenBy: null,
      perjury: false,
      lastTributeAt: null,
      ...(input.kind === 'vassalage' ? { terms: input.terms ?? DEFAULT_TERMS } : {}),
    }
    await repo.insert(treaty)
    const shown = (await view(seat)).treaties.find((t) => t.id === treaty.id)
    return { ok: true, value: shown as TreatyView }
  }

  /** Accepte (destinataire) ou refuse une proposition ; le proposant peut l'annuler. */
  async function answer(seat: string, id: string, accept: boolean): Promise<Result<null>> {
    const treaty = await repo.get(id)
    if (treaty?.status !== 'proposed' || !partyTo(treaty, seat)) {
      return fail('TREATY_NOT_FOUND')
    }
    const now = clock()
    if (treaty.fromSeat === seat) {
      if (accept) return fail('NOT_ALLOWED')
      await repo.update(id, { status: 'cancelled', endedAt: now })
      return { ok: true, value: null }
    }
    if (!accept) {
      await repo.update(id, { status: 'refused', endedAt: now })
      return { ok: true, value: null }
    }
    // Le destinataire accepte dans la limite de ses traités (la proposition y compte déjà).
    if ((await usedBy(seat)) > (await limitOf(seat))) return fail('LIMIT')
    await repo.update(id, { status: 'active', startedAt: now })
    await announce(treaty.fromSeat, treaty.toSeat)
    return { ok: true, value: null }
  }

  /** Rompt un traité en vigueur ; avant sa durée minimale, le seigneur devient parjure. */
  async function breakTreaty(seat: string, id: string): Promise<Result<{ perjury: boolean }>> {
    const treaty = await repo.get(id)
    if (treaty?.status !== 'active' || !partyTo(treaty, seat)) {
      return fail('TREATY_NOT_FOUND')
    }
    const now = clock()
    const perjury = now < (treaty.startedAt ?? 0) + TREATY_MIN_MS
    await repo.update(id, { status: 'broken', endedAt: now, brokenBy: seat, perjury })
    await announce(treaty.fromSeat, treaty.toSeat)
    return { ok: true, value: { perjury } }
  }

  /** Le suzerain perçoit le tribut de son vassal, une fois par jour. */
  async function collect(seat: string, id: string) {
    const treaty = await repo.get(id)
    if (treaty?.status !== 'active' || treaty.kind !== 'vassalage') {
      return fail('TREATY_NOT_FOUND')
    }
    if (treaty.fromSeat !== seat) return fail('NOT_ALLOWED')
    const now = clock()
    if (now < (treaty.lastTributeAt ?? 0) + TRIBUTE_EVERY_MS) return fail('TRIBUTE_NOT_READY')
    const share = vassalTerms(treaty).tribute
    if (share <= 0) return fail('NOT_ALLOWED')
    await repo.update(id, { lastTributeAt: now })
    const paid = deps.tribute ? await deps.tribute(treaty.toSeat, seat, share) : {}
    return { ok: true as const, value: paid }
  }

  /** Ce que le Village et le Territoire demandent aux traités. */
  const relations = {
    async forbidsAttack(attacker: string, defender: string) {
      const peace = (await active(attacker)).some(
        (t) => binds(t, attacker, defender) && PEACE_TREATIES.includes(t.kind),
      )
      return peace || (court ? await court.relations.truce(attacker, defender) : false)
    },
    /** Règles féodales : prendre une ville demande une guerre déclarée. */
    async conquestAllowed(attacker: string, defender: string) {
      return court ? court.relations.conquestAllowed(attacker, defender) : true
    },
    /** Bataille livrée : elle compte au score des guerres. */
    async battle(battle: Parameters<NonNullable<typeof court>['relations']['battle']>[0]) {
      if (court) await court.relations.battle(battle)
    },
    async grantsPassage(walker: string, holder: string) {
      return (await active(walker)).some(
        (t) => binds(t, walker, holder) && PASSAGE_TREATIES.includes(t.kind),
      )
    },
    async defenders(seat: string) {
      return (await active(seat)).filter((t) => DEFENSE_TREATIES.includes(t.kind)).length
    },
    /** Alliés complets d'un seigneur : ils partagent sa victoire. */
    async allies(seat: string) {
      return (await active(seat)).filter((t) => t.kind === 'alliance').map((t) => other(t, seat))
    },
    /** Suzerain d'un seigneur, s'il est vassal. */
    async suzerainOf(seat: string) {
      const bond = (await active(seat)).find((t) => t.kind === 'vassalage' && t.toSeat === seat)
      return bond?.fromSeat ?? null
    },
  }

  return { view, propose, answer, breakTreaty, collect, relations, perjuredUntil, court }
}

export type DiplomacyService = ReturnType<typeof createDiplomacyService>
