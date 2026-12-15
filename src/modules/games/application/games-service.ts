import { type MapSizeName, mapSizeNameOf } from '@/modules/realm/contracts'
import {
  ARCHIVE_GAME,
  type ConfigureGameInput,
  type CreateGameInput,
  type GameStatus,
  type GameView,
  type JoinGameInput,
  type Lifestyle,
  OPEN_MS,
  type SeatView,
  seatOf,
  type Victory,
} from '../contracts'
import { type Claims, judge, type Standing } from '../domain/victories'

/** Partie enregistrée. */
export interface GameRecord {
  id: string
  name: string
  seed: number
  maxPlayers: number
  createdBy: string
  createdAt: number
  endsAt: number
  victories: Victory[]
  endedAt: number | null
  outcome: GameView['outcome']
  /** Conditions de victoire qui doivent durer : depuis quand chaque seigneur les remplit. */
  claims?: Claims
  /** Règles des ères (à la Civilization) : vrai pour les parties créées depuis leur arrivée. */
  civ?: boolean
}

/** Siège enregistré. */
export interface SeatRecord {
  gameId: string
  userId: string
  seatId: string
  villageName: string
  lifestyle: Lifestyle | null
  joinedAt: number
}

/** Port de persistance des parties et des sièges. */
export interface GamesRepository {
  create(game: GameRecord): Promise<void>
  get(gameId: string): Promise<GameRecord | null>
  list(): Promise<GameRecord[]>
  seats(gameId: string): Promise<SeatRecord[]>
  seatsOf(userId: string): Promise<SeatRecord[]>
  /** Ajoute un siège ; faux si le joueur en a déjà un dans cette partie. */
  addSeat(seat: SeatRecord): Promise<boolean>
  end(gameId: string, at: number, outcome: NonNullable<GameView['outcome']>): Promise<void>
  setClaims(gameId: string, claims: Claims): Promise<void>
  /** Réglages modifiés par un administrateur. */
  update(
    gameId: string,
    patch: Partial<Pick<GameRecord, 'name' | 'maxPlayers' | 'endsAt' | 'victories'>>,
  ): Promise<void>
  /** Supprime une partie et ses sièges. */
  remove(gameId: string): Promise<void>
}

/** Ce que les autres modules fournissent au module Parties. */
export interface GamesDeps {
  /** Fonde le village d'un nouveau siège, sur la carte de sa partie. */
  foundVillage?: (seatId: string, name: string, lifestyle: Lifestyle, civ: boolean) => Promise<void>
  /** Vrai si le compte a un village dans l'ancienne partie, archivée. */
  hasArchiveVillage?: (userId: string) => Promise<boolean>
  /** Graine d'une nouvelle carte de continents. */
  newSeed: (size?: MapSizeName) => number
  clock?: () => number
  /** État des seigneurs d'une partie et terres de sa carte, pour juger les victoires. */
  standings?: (game: GameRecord) => Promise<{ lords: Standing[]; land: number }>
}

export type GameResult<T> = { ok: true; value: T } | { ok: false; error: { code: GameError } }
export type GameError =
  | 'NOT_FOUND'
  | 'CLOSED'
  | 'FULL'
  | 'ALREADY_JOINED'
  | 'ENDED'
  | 'NOT_ENDED'
  | 'INVALID'

/** Identifiant d'une nouvelle partie : court, et sans caractère réservé. */
function newGameId() {
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return `p${Array.from(bytes, (b) => (b % 36).toString(36)).join('')}`
}

/** Service des parties : salon, création, adhésion, sièges, et fin. */
export function createGamesService(repo: GamesRepository, deps: GamesDeps) {
  const clock = deps.clock ?? (() => Date.now())

  /** État d'une partie à l'instant donné. */
  function statusOf(game: GameRecord, players: number, now: number): GameStatus {
    if (game.endedAt !== null || now >= game.endsAt) return 'ended'
    if (now < game.createdAt + OPEN_MS && players < game.maxPlayers) return 'open'
    return 'running'
  }

  function view(game: GameRecord, seats: SeatRecord[], userId: string, now: number): GameView {
    return {
      id: game.id,
      name: game.name,
      status: statusOf(game, seats.length, now),
      players: seats.length,
      maxPlayers: game.maxPlayers,
      createdAt: game.createdAt,
      endsAt: game.endsAt,
      victories: game.victories,
      mine: seats.some((seat) => seat.userId === userId),
      outcome: game.outcome,
      seed: game.seed,
      mapSize: mapSizeNameOf(game.seed),
    }
  }

  /** Parties du salon : celles du joueur, celles qu'il peut rejoindre, et les terminées. */
  async function list(userId: string): Promise<GameView[]> {
    const now = clock()
    const games = await repo.list()
    const views = await Promise.all(
      games.map(async (game) => view(game, await repo.seats(game.id), userId, now)),
    )
    // L'ancienne partie, archivée, pour ceux qui y avaient un village.
    if (await deps.hasArchiveVillage?.(userId)) views.push(archiveView())
    return views.sort((a, b) => b.createdAt - a.createdAt)
  }

  /** Vue de l'ancienne partie, en lecture seule. */
  function archiveView(): GameView {
    return {
      id: ARCHIVE_GAME,
      name: 'Ancienne partie',
      status: 'ended',
      players: 0,
      maxPlayers: 0,
      createdAt: 0,
      endsAt: 0,
      victories: [],
      mine: true,
      outcome: null,
      seed: 0,
      mapSize: 'normal',
    }
  }

  /** Une partie ; null si elle n'existe pas. */
  async function get(gameId: string, userId = ''): Promise<GameView | null> {
    if (gameId === ARCHIVE_GAME) return archiveView()
    const game = await repo.get(gameId)
    return game ? view(game, await repo.seats(game.id), userId, clock()) : null
  }

  /** Rejoint une partie ouverte : un siège, et un village fondé sur sa carte. */
  async function join(
    userId: string,
    gameId: string,
    input: JoinGameInput,
  ): Promise<GameResult<SeatView>> {
    const game = await repo.get(gameId)
    if (!game) return { ok: false, error: { code: 'NOT_FOUND' } }
    const seats = await repo.seats(gameId)
    if (seats.some((seat) => seat.userId === userId)) {
      return { ok: false, error: { code: 'ALREADY_JOINED' } }
    }
    const status = statusOf(game, seats.length, clock())
    if (status === 'ended') return { ok: false, error: { code: 'ENDED' } }
    if (seats.length >= game.maxPlayers) return { ok: false, error: { code: 'FULL' } }
    if (status !== 'open') return { ok: false, error: { code: 'CLOSED' } }
    const seat: SeatRecord = {
      gameId,
      userId,
      seatId: seatOf(gameId, userId),
      villageName: input.villageName,
      lifestyle: input.lifestyle,
      joinedAt: clock(),
    }
    if (!(await repo.addSeat(seat))) return { ok: false, error: { code: 'ALREADY_JOINED' } }
    await deps.foundVillage?.(seat.seatId, input.villageName, input.lifestyle, game.civ === true)
    return { ok: true, value: toSeatView(seat) }
  }

  /** Crée une partie, et y fait entrer son créateur. */
  async function create(userId: string, input: CreateGameInput): Promise<GameResult<SeatView>> {
    const now = clock()
    const game: GameRecord = {
      id: newGameId(),
      name: input.name,
      seed: deps.newSeed(input.mapSize ?? 'normal'),
      maxPlayers: input.maxPlayers,
      createdBy: userId,
      createdAt: now,
      endsAt: now + input.durationDays * 24 * 3_600_000,
      victories: input.victories,
      civ: true,
      endedAt: null,
      outcome: null,
    }
    await repo.create(game)
    return join(userId, game.id, input)
  }

  /** Siège du joueur dans une partie ; null s'il n'y joue pas. */
  async function seat(userId: string, gameId: string): Promise<SeatView | null> {
    if (gameId === ARCHIVE_GAME) {
      return (await deps.hasArchiveVillage?.(userId))
        ? { gameId, seatId: userId, villageName: '', lifestyle: null }
        : null
    }
    const found = (await repo.seatsOf(userId)).find((s) => s.gameId === gameId)
    return found ? toSeatView(found) : null
  }

  /** Vrai si la partie n'accepte plus aucune action : terminée, ou archivée. */
  async function isOver(gameId: string) {
    if (gameId === ARCHIVE_GAME) return true
    const game = await repo.get(gameId)
    return !game || game.endedAt !== null || clock() >= game.endsAt
  }

  return {
    list,
    get,
    create,
    join,
    seat,
    isOver,
    /** Sièges d'une partie. */
    seats: (gameId: string) => repo.seats(gameId),
    /** Sièges d'un compte, dans toutes ses parties. */
    seatsOf: (userId: string) => repo.seatsOf(userId),
    /** Graine de la carte d'une partie ; null pour une partie inconnue. */
    async seedOf(gameId: string) {
      return (await repo.get(gameId))?.seed ?? null
    },
    /** Parties sans issue encore, pour la vérification des victoires. */
    async running() {
      return (await repo.list()).filter((game) => game.endedAt === null)
    },
    /**
     * Clôt une partie avant son terme (administration) : elle est jugée comme si le temps
     * était écoulé, le Prestige désignant le vainqueur s'il compte. Faux si elle est inconnue.
     */
    async close(gameId: string) {
      const game = await repo.get(gameId)
      if (!game) return false
      if (game.endedAt !== null) return true
      const now = clock()
      const { lords, land } = deps.standings ? await deps.standings(game) : { lords: [], land: 0 }
      const verdict = judge(
        game.victories,
        lords,
        land,
        game.claims ?? {},
        Math.max(now, game.endsAt),
        game.endsAt,
      )
      await repo.end(gameId, now, verdict.outcome ?? { victory: 'time', winners: [] })
      return true
    },
    /**
     * Juge chaque partie sans issue : une victoire acquise, ou le terme atteint, la clôt.
     * Renvoie les parties closes.
     */
    async checkVictories() {
      if (!deps.standings) return []
      const closed: string[] = []
      for (const game of (await repo.list()).filter((g) => g.endedAt === null)) {
        // Une partie qui ne se laisse pas juger n'empêche pas de juger les autres.
        try {
          const now = clock()
          const { lords, land } = await deps.standings(game)
          const verdict = judge(game.victories, lords, land, game.claims ?? {}, now, game.endsAt)
          if (verdict.outcome) {
            await repo.end(game.id, now, verdict.outcome)
            closed.push(game.id)
          } else if (JSON.stringify(verdict.claims) !== JSON.stringify(game.claims ?? {})) {
            await repo.setClaims(game.id, verdict.claims)
          }
        } catch (error) {
          console.error(`Partie ${game.id} : jugement des victoires impossible`, error)
        }
      }
      return closed
    },
    /**
     * Progression vers chaque victoire active d'une partie : ce que le juge sait de chaque
     * seigneur, et depuis quand les conditions durables sont tenues. Null si la partie est
     * inconnue.
     */
    async progress(gameId: string) {
      const game = await repo.get(gameId)
      if (!game || !deps.standings) return null
      const { lords, land } = await deps.standings(game)
      return {
        victories: game.victories,
        endsAt: game.endsAt,
        lords,
        land,
        claims: game.claims ?? {},
      }
    },
    /**
     * Réglages d'une partie en cours, modifiés par un administrateur : nom, nombre de
     * seigneurs (jamais moins que ceux qui jouent), fin prévue (dans le futur) et victoires.
     */
    async configure(gameId: string, input: ConfigureGameInput): Promise<GameResult<GameView>> {
      const game = await repo.get(gameId)
      if (!game || gameId === ARCHIVE_GAME) return { ok: false, error: { code: 'NOT_FOUND' } }
      const now = clock()
      if (game.endedAt !== null || now >= game.endsAt) {
        return { ok: false, error: { code: 'ENDED' } }
      }
      const players = (await repo.seats(gameId)).length
      if (input.maxPlayers !== undefined && input.maxPlayers < players) {
        return { ok: false, error: { code: 'FULL' } }
      }
      if (input.endsAt !== undefined && input.endsAt <= now) {
        return { ok: false, error: { code: 'INVALID' } }
      }
      await repo.update(gameId, {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.maxPlayers !== undefined ? { maxPlayers: input.maxPlayers } : {}),
        ...(input.endsAt !== undefined ? { endsAt: input.endsAt } : {}),
        ...(input.victories !== undefined ? { victories: input.victories } : {}),
      })
      const updated = (await get(gameId)) as GameView
      return { ok: true, value: updated }
    },
    /** Supprime une partie terminée, et ses sièges ; ses données de jeu restent archivées. */
    async remove(gameId: string): Promise<GameResult<null>> {
      const game = await repo.get(gameId)
      if (!game || gameId === ARCHIVE_GAME) return { ok: false, error: { code: 'NOT_FOUND' } }
      if (game.endedAt === null && clock() < game.endsAt) {
        return { ok: false, error: { code: 'NOT_ENDED' } }
      }
      await repo.remove(gameId)
      return { ok: true, value: null }
    },
    /** Clôt une partie, avec son issue. */
    end: (gameId: string, outcome: NonNullable<GameView['outcome']>) =>
      repo.end(gameId, clock(), outcome),
    /** Partie brute, pour les vérifications du serveur. */
    record: (gameId: string) => repo.get(gameId),
  }
}

function toSeatView(seat: SeatRecord): SeatView {
  return {
    gameId: seat.gameId,
    seatId: seat.seatId,
    villageName: seat.villageName,
    lifestyle: seat.lifestyle,
  }
}

export type GamesService = ReturnType<typeof createGamesService>
