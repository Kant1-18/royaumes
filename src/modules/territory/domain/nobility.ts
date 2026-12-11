/**
 * Noblesse d'un joueur, en TypeScript pur : les lieux dont il a unifié le territoire, sur la
 * carte courante. Le village principal s'unifie en premier ; chaque unification élève le
 * joueur d'un titre, de baron à roi.
 */

/** Lieu dont on unifie le territoire : le village principal ou une colonie. */
export type SiteKind = 'village' | 'colony'

/** Titres de noblesse, dans l'ordre : le rang 1 est celui de baron. */
export const TITLES = ['Baron', 'Vicomte', 'Comte', 'Marquis', 'Duc', 'Roi', 'Empereur'] as const
export type Title = (typeof TITLES)[number]

/** Rang de l'empereur : le village principal et dix colonies unifiés. */
export const EMPEROR_RANK = 11

/**
 * Titre attaché à un rang (nombre d'unifications) ; null sans unification. Le roi le reste
 * jusqu'à ce que son village et dix colonies soient unifiés : il devient alors empereur.
 */
/** Rang qui donne un titre : le nombre d'unifications. */
export const rankOf = (title: Title) =>
  title === 'Empereur' ? EMPEROR_RANK : TITLES.indexOf(title) + 1

export function titleOf(rank: number): Title | null {
  if (rank <= 0) return null
  if (rank >= EMPEROR_RANK) return 'Empereur'
  return TITLES[Math.min(rank, TITLES.length - 1) - 1] as Title
}

export interface Unification {
  kind: SiteKind
  tiles: string[]
  at: number
  /** Règles des ères : étape d'unification du village (1 : baron, 2 : vicomte). */
  stage?: number
}

/**
 * Règles des ères : rayons des deux unifications du village (les deux premières cases le
 * sont dès sa fondation), et bourgs qui font chaque titre au-delà de vicomte.
 */
export const VILLAGE_STAGE_RANGES: readonly number[] = [4, 6]
export const BOROUGH_TITLES: readonly { boroughs: number; rank: number }[] = [
  { boroughs: 10, rank: EMPEROR_RANK },
  { boroughs: 5, rank: 6 },
  { boroughs: 3, rank: 5 },
  { boroughs: 2, rank: 4 },
  { boroughs: 1, rank: 3 },
]

/**
 * Rang de noblesse des règles des ères : baron puis vicomte par les deux unifications du
 * village, puis comte (1 bourg), marquis (2), duc (3), roi (5), empereur (10).
 */
export function civRank(villageStage: number, boroughs: number): number {
  const fromBoroughs = BOROUGH_TITLES.find((t) => boroughs >= t.boroughs)?.rank ?? 0
  return Math.max(Math.min(villageStage, 2), fromBoroughs)
}

/** Rang d'un ensemble d'unifications : leur nombre, ou la règle des ères. */
export function rankOfSites(sites: Record<string, Unification>, civ = false): number {
  if (!civ) return Object.keys(sites).length
  const all = Object.values(sites)
  const village = all.find((site) => site.kind === 'village')
  const boroughs = all.filter((site) => site.kind === 'colony').length
  return civRank(village ? (village.stage ?? 2) : 0, boroughs)
}

export interface NobilityState {
  /** Carte sur laquelle les unifications ont eu lieu : une nouvelle carte les efface. */
  world: number
  /** Lieux unifiés, par case. */
  sites: Record<string, Unification>
}

export const initialNobility: NobilityState = { world: 0, sites: {} }

export type NobilityEvent =
  | {
      type: 'SiteUnified'
      data: {
        unificationId: string
        playerId: string
        site: string
        kind: SiteKind
        tiles: string[]
        rank: number
        world: number
        /** Bourg conquis sur un autre joueur, et non unifié. */
        conquered?: true
        /** Règles des ères : première étape de l'unification du village. */
        stage?: number
        at: number
      }
    }
  /** Bourg perdu, conquis par un autre joueur : le titre qu'il portait est perdu avec lui. */
  | { type: 'SiteLost'; data: { site: string; to: string; world: number; at: number } }
  /** Règles des ères : seconde unification du village, sur un rayon plus large (vicomte). */
  | {
      type: 'SiteDeepened'
      data: {
        unificationId: string
        site: string
        tiles: string[]
        stage: number
        rank: number
        world: number
        at: number
      }
    }
  /**
   * Décision « unifier le royaume » : des terres reliées au village rejoignent son territoire
   * unifié, sans titre de plus.
   */
  | {
      type: 'SiteExtended'
      data: { unificationId: string; site: string; tiles: string[]; world: number; at: number }
    }

export type NobilityCommand =
  | {
      type: 'Unify'
      unificationId: string
      playerId: string
      site: string
      kind: SiteKind
      /** Cases du territoire à unifier : toutes doivent être tenues par le joueur. */
      tiles: string[]
      world: number
      /** Règles des ères : rang par la règle des titres, et unification du village par étapes. */
      civ?: boolean
    }
  /** Règles des ères : seconde unification du village. */
  | {
      type: 'Deepen'
      unificationId: string
      site: string
      tiles: string[]
      world: number
    }
  /** Bourg conquis : il compte aussitôt pour le titre du vainqueur, village unifié ou non. */
  | {
      type: 'Annex'
      unificationId: string
      playerId: string
      site: string
      tiles: string[]
      world: number
      civ?: boolean
    }
  /** Bourg perdu au profit d'un autre joueur. */
  | { type: 'Lose'; site: string; to: string; world: number }
  /** Étend le territoire unifié du village à des terres qui lui sont reliées. */
  | { type: 'Extend'; unificationId: string; tiles: string[]; world: number }

export type NobilityError =
  | { code: 'ALREADY_UNIFIED' }
  /** La décision demande un titre que le joueur n'a pas encore. */
  | { code: 'TITLE_REQUIRED'; title: Title }
  | { code: 'VILLAGE_FIRST' }
  | { code: 'NOTHING_TO_UNIFY' }

export type NobilityDecision =
  | { ok: true; events: NobilityEvent[] }
  | { ok: false; error: NobilityError }

/** Unifications de la carte courante : celles d'une carte précédente ne comptent plus. */
export const current = (state: NobilityState, world: number): NobilityState =>
  state.world === world ? state : { world, sites: {} }

export function evolveNobility(state: NobilityState, event: NobilityEvent): NobilityState {
  if (event.type === 'SiteExtended') {
    const base = current(state, event.data.world)
    const site = base.sites[event.data.site]
    if (!site) return base
    const tiles = [...new Set([...site.tiles, ...event.data.tiles])]
    return { ...base, sites: { ...base.sites, [event.data.site]: { ...site, tiles } } }
  }
  if (event.type === 'SiteDeepened') {
    const base = current(state, event.data.world)
    const site = base.sites[event.data.site]
    if (!site) return base
    const tiles = [...new Set([...site.tiles, ...event.data.tiles])]
    return {
      ...base,
      sites: { ...base.sites, [event.data.site]: { ...site, tiles, stage: event.data.stage } },
    }
  }
  if (event.type === 'SiteLost') {
    const { [event.data.site]: _lost, ...sites } = current(state, event.data.world).sites
    return { world: event.data.world, sites }
  }
  const { data } = event
  const base = current(state, data.world)
  return {
    world: data.world,
    sites: {
      ...base.sites,
      [data.site]: {
        kind: data.kind,
        tiles: data.tiles,
        at: data.at,
        ...(data.stage ? { stage: data.stage } : {}),
      },
    },
  }
}

export const replayNobility = (events: NobilityEvent[]) =>
  events.reduce(evolveNobility, initialNobility)

export function decideNobility(
  state: NobilityState,
  command: NobilityCommand,
  now: number,
): NobilityDecision {
  const sites = current(state, command.world).sites
  if (command.type === 'Extend') {
    // La décision n'est ouverte qu'au village dont le territoire est déjà unifié.
    const village = Object.entries(sites).find(([, site]) => site.kind === 'village')
    if (!village) return { ok: false, error: { code: 'VILLAGE_FIRST' } }
    const known = new Set(village[1].tiles)
    const tiles = command.tiles.filter((tileId) => !known.has(tileId))
    if (tiles.length === 0) return { ok: false, error: { code: 'NOTHING_TO_UNIFY' } }
    return {
      ok: true,
      events: [
        {
          type: 'SiteExtended',
          data: {
            unificationId: command.unificationId,
            site: village[0],
            tiles,
            world: command.world,
            at: now,
          },
        },
      ],
    }
  }
  if (command.type === 'Deepen') {
    const village = sites[command.site]
    if (village?.kind !== 'village') return { ok: false, error: { code: 'VILLAGE_FIRST' } }
    const stage = (village.stage ?? 2) + 1
    if (stage > VILLAGE_STAGE_RANGES.length)
      return { ok: false, error: { code: 'ALREADY_UNIFIED' } }
    const after = { ...sites, [command.site]: { ...village, stage } }
    return {
      ok: true,
      events: [
        {
          type: 'SiteDeepened',
          data: {
            unificationId: command.unificationId,
            site: command.site,
            tiles: command.tiles,
            stage,
            rank: rankOfSites(after, true),
            world: command.world,
            at: now,
          },
        },
      ],
    }
  }
  if (command.type === 'Lose') {
    if (!(command.site in sites)) return { ok: true, events: [] }
    const { site, to, world } = command
    return { ok: true, events: [{ type: 'SiteLost', data: { site, to, world, at: now } }] }
  }
  if (command.type === 'Annex') {
    // Une conquête déjà enregistrée ne produit rien.
    if (command.site in sites) return { ok: true, events: [] }
    return {
      ok: true,
      events: [
        {
          type: 'SiteUnified',
          data: {
            unificationId: command.unificationId,
            playerId: command.playerId,
            site: command.site,
            kind: 'colony',
            tiles: command.tiles,
            rank: rankOfSites(
              { ...sites, [command.site]: { kind: 'colony', tiles: [], at: now } },
              command.civ,
            ),
            world: command.world,
            conquered: true,
            at: now,
          },
        },
      ],
    }
  }
  if (command.site in sites) return { ok: false, error: { code: 'ALREADY_UNIFIED' } }
  // Le village principal d'abord : les colonies ne s'unifient qu'ensuite.
  const villageDone = Object.values(sites).some((site) => site.kind === 'village')
  if (command.kind === 'colony' && !villageDone) {
    return { ok: false, error: { code: 'VILLAGE_FIRST' } }
  }
  if (command.tiles.length === 0) return { ok: false, error: { code: 'NOTHING_TO_UNIFY' } }
  // Règles des ères : la première unification du village n'en est que la première étape.
  const civStage = command.civ && command.kind === 'village' ? 1 : undefined
  return {
    ok: true,
    events: [
      {
        type: 'SiteUnified',
        data: {
          unificationId: command.unificationId,
          playerId: command.playerId,
          site: command.site,
          kind: command.kind,
          tiles: command.tiles,
          rank: rankOfSites(
            {
              ...sites,
              [command.site]: {
                kind: command.kind,
                tiles: [],
                at: now,
                ...(civStage ? { stage: civStage } : {}),
              },
            },
            command.civ,
          ),
          world: command.world,
          ...(civStage ? { stage: civStage } : {}),
          at: now,
        },
      },
    ],
  }
}
