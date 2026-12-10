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
        at: number
      }
    }
  /** Bourg perdu, conquis par un autre joueur : le titre qu'il portait est perdu avec lui. */
  | { type: 'SiteLost'; data: { site: string; to: string; world: number; at: number } }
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
    }
  /** Bourg conquis : il compte aussitôt pour le titre du vainqueur, village unifié ou non. */
  | {
      type: 'Annex'
      unificationId: string
      playerId: string
      site: string
      tiles: string[]
      world: number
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
  if (event.type === 'SiteLost') {
    const { [event.data.site]: _lost, ...sites } = current(state, event.data.world).sites
    return { world: event.data.world, sites }
  }
  const { data } = event
  const base = current(state, data.world)
  return {
    world: data.world,
    sites: { ...base.sites, [data.site]: { kind: data.kind, tiles: data.tiles, at: data.at } },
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
            rank: Object.keys(sites).length + 1,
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
          rank: Object.keys(sites).length + 1,
          world: command.world,
          at: now,
        },
      },
    ],
  }
}
