/**
 * Victoires d'une partie, en TypeScript pur : à partir de l'état de chaque seigneur, le juge
 * dit si une victoire est acquise, et tient les conditions qui doivent durer (24 h).
 */
/** Victoires possibles (les mêmes que celles des contrats du module). */
export type Victory =
  | 'domination'
  | 'hegemony'
  | 'empire'
  | 'prosperity'
  | 'alliance'
  | 'prestige'
  | 'science'
  | 'religion'
  | 'economy'

/** Ce que le juge sait d'un seigneur. */
export interface Standing {
  seatId: string
  name: string
  score: number
  /** Rang de noblesse : 11 fait un Empereur. */
  nobility: number
  /** Cases qu'il tient. */
  tiles: number
  /** Faux si sa capitale est tombée et n'est pas encore relevée. */
  placed: boolean
  /** Merveille achevée. */
  wonder: boolean
  /** Son suzerain, s'il est vassal. */
  suzerain: string | null
  /** Ses alliés par alliance complète. */
  allies: string[]
  /** Règles des ères : son ère, son Grand Projet, sa Sainte Cité, sa piété, l'or du commerce. */
  era?: number
  project?: boolean
  holyCity?: boolean
  piety?: number
  tradeEarned?: number
}

/** Conditions qui doivent durer : depuis quand chaque seigneur les remplit. */
export type Claims = Partial<Record<'empire' | 'hegemony' | 'religion', Record<string, number>>>

export interface Verdict {
  outcome: { victory: Victory | 'time'; winners: string[] } | null
  claims: Claims
}

/** Durée pendant laquelle l'Empire ou l'Hégémonie doit être tenu. */
export const HOLD_MS = 24 * 3_600_000
/** Rang d'Empereur. */
export const EMPEROR_RANK = 11
/** Part des terres de la carte qui fait l'Hégémonie. */
export const HEGEMONY_SHARE = 0.5
/** Part des capitales qu'une alliance doit réunir. */
export const ALLIANCE_SHARE = 0.75
/** Or des routes commerciales qui fait la victoire économique. */
export const ECONOMY_GOLD = 100_000

const names = (lords: Standing[], ids: string[]) =>
  ids.map((id) => lords.find((l) => l.seatId === id)?.name ?? id)

/** Membres de l'alliance complète d'un seigneur, lui compris (composante connexe). */
function allianceOf(lords: Standing[], seat: string): string[] {
  const group = new Set([seat])
  const queue = [seat]
  while (queue.length > 0) {
    const current = lords.find((l) => l.seatId === queue.pop())
    for (const ally of current?.allies ?? []) {
      if (!group.has(ally)) {
        group.add(ally)
        queue.push(ally)
      }
    }
  }
  return [...group].sort()
}

/** Seigneurs tenus par un groupe : ses membres, et leurs vassaux. */
function heldBy(lords: Standing[], group: string[]) {
  return lords.filter((l) => group.includes(l.seatId) || (l.suzerain && group.includes(l.suzerain)))
}

/**
 * Juge une partie. Les victoires sont examinées dans un ordre fixe ; la première acquise
 * clôt la partie. Au terme de la partie, le Prestige (s'il compte) désigne le meilleur score.
 */
export function judge(
  victories: readonly Victory[],
  lords: Standing[],
  land: number,
  previous: Claims,
  now: number,
  endsAt: number,
): Verdict {
  const active = new Set(victories)
  const claims: Claims = {}
  const finish = (victory: Victory | 'time', winners: string[]): Verdict => ({
    outcome: { victory, winners: names(lords, winners) },
    claims,
  })

  // Conditions durables : qui les remplit, et depuis quand.
  const hold = (key: 'empire' | 'hegemony' | 'religion', holders: Standing[]) => {
    const since: Record<string, number> = {}
    for (const lord of holders) since[lord.seatId] = previous[key]?.[lord.seatId] ?? now
    if (holders.length > 0) claims[key] = since
    return holders.filter((l) => now - (since[l.seatId] ?? now) >= HOLD_MS)
  }
  const emperors = hold(
    'empire',
    active.has('empire') ? lords.filter((l) => l.nobility >= EMPEROR_RANK) : [],
  )
  const hegemons = hold(
    'hegemony',
    active.has('hegemony') && land > 0
      ? lords.filter((l) => l.tiles >= Math.ceil(land * HEGEMONY_SHARE))
      : [],
  )

  const prophets = hold(
    'religion',
    active.has('religion') ? lords.filter((l) => l.holyCity && l.placed) : [],
  )

  // Victoire scientifique : le premier Grand Projet achevé ; économique : l'or du commerce.
  if (active.has('science')) {
    const scientist = lords.find((l) => l.project)
    if (scientist) return finish('science', [scientist.seatId])
  }
  if (active.has('economy')) {
    const merchant = lords
      .filter((l) => (l.tradeEarned ?? 0) >= ECONOMY_GOLD)
      .sort((a, b) => (b.tradeEarned ?? 0) - (a.tradeEarned ?? 0))[0]
    if (merchant) return finish('economy', [merchant.seatId])
  }
  if (prophets.length > 0) return finish('religion', [prophets[0]?.seatId as string])

  if (lords.length >= 2) {
    // Domination : chaque autre seigneur est vassal, ou sa capitale est tombée.
    if (active.has('domination')) {
      const master = lords.find((x) =>
        lords.every((o) => o.seatId === x.seatId || o.suzerain === x.seatId || !o.placed),
      )
      if (master?.placed) return finish('domination', [master.seatId])
    }
    // Alliance : une alliance complète réunit les trois quarts des capitales.
    if (active.has('alliance')) {
      for (const lord of lords) {
        const group = allianceOf(lords, lord.seatId)
        if (group.length < 2) continue
        const held = heldBy(lords, group).filter((l) => l.placed).length
        if (held >= Math.ceil(lords.length * ALLIANCE_SHARE)) return finish('alliance', group)
      }
    }
  }
  if (active.has('prosperity')) {
    const builders = lords.filter((l) => l.wonder)
    if (builders.length > 0)
      return finish(
        'prosperity',
        builders.map((l) => l.seatId),
      )
  }
  if (emperors.length > 0) return finish('empire', [emperors[0]?.seatId as string])
  if (hegemons.length > 0) return finish('hegemony', [hegemons[0]?.seatId as string])

  // Terme de la partie.
  if (now >= endsAt) {
    if (!active.has('prestige') || lords.length === 0) return finish('time', [])
    const best = Math.max(...lords.map((l) => l.score))
    return finish(
      'prestige',
      lords.filter((l) => l.score === best).map((l) => l.seatId),
    )
  }
  return { outcome: null, claims }
}
