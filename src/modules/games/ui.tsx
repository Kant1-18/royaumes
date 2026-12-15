'use client'
import { hc } from 'hono/client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { HOLY_CITY_PIETY } from '@/modules/realm/contracts'
import { Icon } from '@/ui/icons'
import type { GamesApi } from './api'
import {
  ARCHIVE_GAME,
  DEFAULT_VICTORIES,
  type GameView,
  LIFESTYLE_TEXTS,
  LIFESTYLES,
  type Lifestyle,
  MAP_SIZE_TEXTS,
  type MapSizeName,
  type SeatView,
  VICTORIES,
  VICTORY_TEXTS,
  type Victory,
} from './contracts'
import {
  ALLIANCE_SHARE,
  ECONOMY_GOLD,
  EMPEROR_RANK,
  HEGEMONY_SHARE,
  type Standing,
} from './domain/victories'

/** Client HTTP typé du module Parties. */
const client = hc<GamesApi>('/api/games')

/** Messages des refus du salon. */
const ERRORS: Record<string, string> = {
  NOT_FOUND: 'Cette partie n’existe plus.',
  CLOSED: 'Cette partie n’accepte plus de nouveaux seigneurs.',
  FULL: 'Cette partie est complète.',
  ALREADY_JOINED: 'Vous jouez déjà dans cette partie.',
  ENDED: 'Cette partie est terminée.',
  INVALID_INPUT: 'Saisie invalide.',
}

const STATUS_LABELS = { open: 'Ouverte', running: 'En cours', ended: 'Terminée' } as const

/** Durée restante, en jours et heures. */
function remaining(ms: number) {
  if (ms <= 0) return 'terminée'
  const hours = Math.floor(ms / 3_600_000)
  return hours >= 24 ? `${Math.floor(hours / 24)} j ${hours % 24} h` : `${hours} h`
}

/** Choix du mode de vie : une carte par mode, avec ses bonus. */
function LifestylePicker({
  value,
  onChange,
}: {
  value: Lifestyle
  onChange: (lifestyle: Lifestyle) => void
}) {
  return (
    <fieldset className="lifestyles">
      <legend>Mode de vie</legend>
      {LIFESTYLES.map((lifestyle) => (
        <label key={lifestyle} className="lifestyle" data-selected={value === lifestyle}>
          <input
            type="radio"
            name="lifestyle"
            value={lifestyle}
            checked={value === lifestyle}
            onChange={() => onChange(lifestyle)}
          />
          <b>{LIFESTYLE_TEXTS[lifestyle].name}</b>
          <span className="muted">{LIFESTYLE_TEXTS[lifestyle].bonus}</span>
        </label>
      ))}
    </fieldset>
  )
}

/**
 * Salon : les parties du joueur, celles qu'il peut rejoindre, la création d'une partie, et
 * les parties terminées (dont l'ancienne partie, archivée).
 */
export function LobbyScreen() {
  const router = useRouter()
  const [games, setGames] = useState<GameView[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [joining, setJoining] = useState<string | null>(null)
  const [villageName, setVillageName] = useState('')
  const [lifestyle, setLifestyle] = useState<Lifestyle>('stewardship')
  const [creating, setCreating] = useState(false)
  const [victories, setVictories] = useState<Victory[]>(DEFAULT_VICTORIES)
  const [busy, setBusy] = useState(false)
  const now = Date.now()

  const load = useCallback(async () => {
    const res = await client.index.$get()
    if (res.ok) setGames(((await res.json()) as { games: GameView[] }).games)
  }, [])
  useEffect(() => {
    load()
  }, [load])

  /** Ouvre une partie où le joueur a un siège. */
  async function enter(id: string) {
    const res = await client[':id'].enter.$post({ param: { id } })
    if (res.ok) router.push(id === ARCHIVE_GAME ? '/war' : '/village')
  }

  async function answer(res: Response) {
    setBusy(false)
    if (res.ok) {
      router.push('/village')
      return
    }
    const body = (await res.json().catch(() => ({}))) as { error?: { code?: string } }
    setError(ERRORS[body.error?.code ?? ''] ?? 'La demande a échoué.')
  }

  async function join(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    answer(await client[':id'].join.$post({ param: { id }, json: { villageName, lifestyle } }))
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError(null)
    answer(
      await client.index.$post({
        json: {
          name: String(form.get('name')),
          maxPlayers: Number(form.get('maxPlayers')),
          durationDays: Number(form.get('durationDays')),
          victories,
          villageName,
          lifestyle,
          mapSize: String(form.get('mapSize') ?? 'normal') as MapSizeName,
        },
      }),
    )
  }

  const mine = games?.filter((g) => g.mine && g.status !== 'ended') ?? []
  const open = games?.filter((g) => !g.mine && g.status === 'open') ?? []
  const ended = games?.filter((g) => g.status === 'ended') ?? []

  /** Nom du village et mode de vie, communs à l'adhésion et à la création. */
  const seatFields = (
    <>
      <input
        aria-label="Nom de votre village"
        placeholder="Nom de votre village"
        value={villageName}
        minLength={2}
        maxLength={30}
        required
        onChange={(e) => setVillageName(e.target.value)}
      />
      <LifestylePicker value={lifestyle} onChange={setLifestyle} />
    </>
  )

  return (
    <>
      <h1>Parties</h1>
      {error && (
        <p className="error" role="status">
          {error}
        </p>
      )}

      <section className="panel" aria-label="Mes parties">
        <h2>Mes parties</h2>
        {games && mine.length === 0 && (
          <p className="muted">Vous ne jouez dans aucune partie : rejoignez-en une, ou créez-la.</p>
        )}
        <ul className="games">
          {mine.map((game) => (
            <li key={game.id} className="game">
              <span>
                <b>{game.name}</b> <span className="badge">{STATUS_LABELS[game.status]}</span>
                <br />
                <span className="muted">
                  {game.players}/{game.maxPlayers} seigneurs · fin dans{' '}
                  {remaining(game.endsAt - now)} · carte{' '}
                  {MAP_SIZE_TEXTS[game.mapSize].toLowerCase()}
                </span>
                <VictoryRules victories={game.victories} />
              </span>
              <button type="button" onClick={() => enter(game.id)}>
                Jouer
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel" aria-label="Parties ouvertes">
        <h2>Parties ouvertes</h2>
        {games && open.length === 0 && (
          <p className="muted">Aucune partie n’attend de seigneur pour le moment.</p>
        )}
        <ul className="games">
          {open.map((game) => (
            <li key={game.id} className="game">
              <span>
                <b>{game.name}</b>
                <br />
                <span className="muted">
                  {game.players}/{game.maxPlayers} seigneurs · fin dans{' '}
                  {remaining(game.endsAt - now)} · victoires :{' '}
                  {game.victories.map((v) => VICTORY_TEXTS[v].name).join(', ')} · carte{' '}
                  {MAP_SIZE_TEXTS[game.mapSize].toLowerCase()}
                </span>
                <VictoryRules victories={game.victories} />
              </span>
              {joining === game.id ? (
                <form className="join-form" onSubmit={(e) => join(e, game.id)}>
                  {seatFields}
                  <button type="submit" disabled={busy || villageName.trim().length < 2}>
                    Entrer dans la partie
                  </button>
                </form>
              ) : (
                <button type="button" onClick={() => setJoining(game.id)}>
                  Rejoindre
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="panel" aria-label="Créer une partie">
        <h2>Créer une partie</h2>
        {!creating ? (
          <button type="button" onClick={() => setCreating(true)}>
            Nouvelle partie
          </button>
        ) : (
          <form className="create-form" onSubmit={create}>
            <input
              name="name"
              placeholder="Nom de la partie"
              minLength={2}
              maxLength={40}
              required
            />
            <label>
              Seigneurs au plus{' '}
              <input name="maxPlayers" type="number" min={2} max={16} defaultValue={8} />
            </label>
            <label>
              Durée (jours){' '}
              <input name="durationDays" type="number" min={1} max={60} defaultValue={14} />
            </label>
            <label>
              Taille de la carte{' '}
              <select name="mapSize" defaultValue="normal">
                {(Object.keys(MAP_SIZE_TEXTS) as MapSizeName[]).map((size) => (
                  <option key={size} value={size}>
                    {MAP_SIZE_TEXTS[size]}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="victories">
              <legend>Victoires possibles</legend>
              {VICTORIES.map((victory) => (
                <label key={victory} title={VICTORY_TEXTS[victory].rule}>
                  <input
                    type="checkbox"
                    checked={victories.includes(victory)}
                    onChange={(e) =>
                      setVictories(
                        e.target.checked
                          ? [...victories, victory]
                          : victories.filter((v) => v !== victory),
                      )
                    }
                  />{' '}
                  <b>{VICTORY_TEXTS[victory].name}</b>{' '}
                  <span className="muted">{VICTORY_TEXTS[victory].rule}</span>
                </label>
              ))}
            </fieldset>
            {seatFields}
            <button
              type="submit"
              disabled={busy || victories.length === 0 || villageName.trim().length < 2}
            >
              Créer et entrer
            </button>
          </form>
        )}
      </section>

      {ended.length > 0 && (
        <section className="panel" aria-label="Parties terminées">
          <h2>Parties terminées</h2>
          <ul className="games">
            {ended.map((game) => (
              <li key={game.id} className="game">
                <span>
                  <b>{game.name}</b>
                  <br />
                  <span className="muted">
                    {game.id === ARCHIVE_GAME
                      ? 'L’ancien royaume, avant les parties : consultation seulement.'
                      : game.outcome
                        ? `Victoire : ${game.outcome.victory === 'time' ? 'fin du temps' : VICTORY_TEXTS[game.outcome.victory].name} — ${game.outcome.winners.join(', ')}`
                        : 'Terminée'}
                  </span>
                </span>
                {game.mine && (
                  <button type="button" className="ghost" onClick={() => enter(game.id)}>
                    Consulter
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

/**
 * Fin de partie : la victoire et ses vainqueurs, en tête de chaque écran d'une partie close.
 * La partie se consulte encore, sans plus se jouer.
 */
export function GameOver({ outcome }: { outcome: GameView['outcome'] }) {
  return (
    <section className="panel game-over" aria-label="Fin de la partie">
      <span className="eyebrow">Partie terminée</span>
      {outcome ? (
        <h2>
          <Icon name="trophy" />{' '}
          {outcome.victory === 'time'
            ? 'Le temps est écoulé, sans vainqueur'
            : `${VICTORY_TEXTS[outcome.victory].name} : ${outcome.winners.join(', ')}`}
        </h2>
      ) : (
        <h2>Le temps est écoulé : le vainqueur va être proclamé.</h2>
      )}
      {outcome && outcome.victory !== 'time' && (
        <p className="muted">{VICTORY_TEXTS[outcome.victory].rule}</p>
      )}
      <p className="muted">
        La partie se consulte encore, sans plus se jouer.{' '}
        <Link href="/parties">Retour au salon</Link>
      </p>
    </section>
  )
}

/** Progression d'une victoire : la valeur et l'objectif de chaque seigneur. */
interface Track {
  victory: Victory
  goal: number
  unit: string
  value: (lord: Standing, all: Standing[]) => number
  note?: (lord: Standing) => string | null
}

const TRACKS: Track[] = [
  {
    victory: 'domination',
    goal: 1,
    unit: 'seigneurs soumis',
    value: (l, all) =>
      all.filter((o) => o.seatId !== l.seatId && (o.suzerain === l.seatId || !o.placed)).length /
      Math.max(1, all.length - 1),
  },
  {
    victory: 'hegemony',
    goal: 1,
    unit: 'de la moitié des terres',
    value: () => 0,
  },
  { victory: 'empire', goal: EMPEROR_RANK, unit: 'rang', value: (l) => l.nobility },
  { victory: 'prosperity', goal: 1, unit: 'Merveille', value: (l) => (l.wonder ? 1 : 0) },
  {
    victory: 'alliance',
    goal: 1,
    unit: 'des capitales requises (alliance complète)',
    value: (l, all) => (l.allies.length + 1) / Math.max(1, Math.ceil(all.length * ALLIANCE_SHARE)),
  },
  { victory: 'prestige', goal: 0, unit: 'points', value: (l) => l.score },
  {
    victory: 'science',
    goal: 6,
    unit: 'ères (puis le Grand Projet)',
    value: (l) => (l.era ?? 0) + 1,
    note: (l) => (l.project ? 'Grand Projet achevé' : null),
  },
  {
    victory: 'religion',
    goal: HOLY_CITY_PIETY,
    unit: 'piété',
    value: (l) => l.piety ?? 0,
    note: (l) => (l.holyCity ? 'Sainte Cité fondée' : null),
  },
  {
    victory: 'economy',
    goal: ECONOMY_GOLD,
    unit: 'or du commerce',
    value: (l) => l.tradeEarned ?? 0,
  },
]

/**
 * Course aux victoires de la partie : pour chaque victoire active, votre progression et celle
 * du seigneur le plus avancé.
 */
export function VictoryProgress({ gameId, seatId }: { gameId: string; seatId: string }) {
  const [data, setData] = useState<{
    victories: Victory[]
    endsAt: number
    lords: Standing[]
    land: number
  } | null>(null)
  useEffect(() => {
    let live = true
    const load = async () => {
      const res = await client[':id'].progress.$get({ param: { id: gameId } })
      if (res.ok && live) setData(((await res.json()) as { progress: typeof data }).progress)
    }
    load()
    const timer = setInterval(load, 60_000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [gameId])
  if (!data) return null
  const me = data.lords.find((l) => l.seatId === seatId)
  const hegemony = Math.ceil(data.land * HEGEMONY_SHARE)
  const rows = TRACKS.filter((t) => data.victories.includes(t.victory)).map((track) => {
    const value =
      track.victory === 'hegemony'
        ? (l: Standing) => l.tiles / Math.max(1, hegemony)
        : (l: Standing) => track.value(l, data.lords)
    const leader = [...data.lords].sort((a, b) => value(b) - value(a))[0]
    const best = Math.max(...data.lords.map(value), 1)
    const goal = track.victory === 'prestige' ? best : track.victory === 'hegemony' ? 1 : track.goal
    return { track, value, leader, goal }
  })
  const show = (track: Track, n: number) =>
    track.victory === 'domination' || track.victory === 'hegemony' || track.victory === 'alliance'
      ? `${Math.round(n * 100)} %`
      : Math.floor(n).toLocaleString('fr-FR')
  return (
    <section className="panel victory-progress" aria-label="Course aux victoires">
      <h2>
        <Icon name="trophy" /> Conditions de victoire
      </h2>
      <p className="muted">
        Première victoire atteinte, la partie s’arrête. Sans vainqueur, elle se termine le{' '}
        {new Date(data.endsAt).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' })}
        {data.victories.includes('prestige')
          ? ' : le meilleur score l’emporte alors (victoire de Prestige).'
          : ', sans vainqueur.'}
      </p>
      <ul>
        {rows.map(({ track, value, leader, goal }) => {
          const mine = me ? value(me) : 0
          const top = leader ? value(leader) : 0
          return (
            <li key={track.victory}>
              <span className="victory-name">
                <b>{VICTORY_TEXTS[track.victory].name}</b>
                <small className="muted">{VICTORY_TEXTS[track.victory].rule}</small>
              </span>
              <span className="progress-pair">
                <span className="progress-bar" data-me>
                  <span
                    style={{ width: `${Math.min(100, (mine / Math.max(goal, 1e-9)) * 100)}%` }}
                  />
                </span>
                <small>
                  Vous : {show(track, mine)}
                  {goal > 0 &&
                  track.victory !== 'prestige' &&
                  track.victory !== 'domination' &&
                  track.victory !== 'hegemony'
                    ? ` / ${show(track, goal)}`
                    : ''}{' '}
                  {track.unit}
                  {me && track.note?.(me) ? ` · ${track.note(me)}` : ''}
                </small>
                {leader && leader.seatId !== seatId && (
                  <>
                    <span className="progress-bar">
                      <span
                        style={{ width: `${Math.min(100, (top / Math.max(goal, 1e-9)) * 100)}%` }}
                      />
                    </span>
                    <small className="muted">
                      En tête : {leader.name} · {show(track, top)}
                      {track.note?.(leader) ? ` · ${track.note(leader)}` : ''}
                    </small>
                  </>
                )}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Conditions de victoire d'une partie, dépliables. */
function VictoryRules({ victories }: { victories: readonly Victory[] }) {
  if (victories.length === 0) return null
  return (
    <details className="victory-rules">
      <summary>Conditions de victoire</summary>
      <ul>
        {victories.map((v) => (
          <li key={v}>
            <b>{VICTORY_TEXTS[v].name}</b> : {VICTORY_TEXTS[v].rule}
          </li>
        ))}
      </ul>
    </details>
  )
}

/**
 * Fin de partie, annoncée en direct à chaque seigneur : victoire ou défaite, la victoire
 * obtenue et ses vainqueurs. La partie est relue régulièrement ; une fois l'annonce fermée,
 * elle ne revient pas (le bandeau de fin de partie reste).
 */
export function GameEndWatcher({ gameId }: { gameId: string }) {
  const [ending, setEnding] = useState<{
    outcome: NonNullable<GameView['outcome']>
    villageName: string
  } | null>(null)
  const router = useRouter()

  useEffect(() => {
    const key = `royaumes-fin-${gameId}`
    let live = true
    const check = async () => {
      const res = await client.current.$get()
      if (!res.ok || !live) return
      const body = (await res.json()) as { game: GameView | null; seat: SeatView | null }
      if (body.game?.id !== gameId || !body.game.outcome) return
      if (window.localStorage.getItem(key)) return
      setEnding({ outcome: body.game.outcome, villageName: body.seat?.villageName ?? '' })
      // Les écrans relisent la partie : elle passe en consultation seule.
      router.refresh()
    }
    check()
    const timer = setInterval(check, 15_000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [gameId, router])

  if (!ending) return null
  const { outcome, villageName } = ending
  const won = outcome.winners.includes(villageName)
  const victory = outcome.victory === 'time' ? null : outcome.victory
  const timeUp = victory === null
  const close = () => {
    window.localStorage.setItem(`royaumes-fin-${gameId}`, '1')
    setEnding(null)
  }
  return (
    <div className="game-end" role="dialog" aria-modal="true" aria-label="Fin de la partie">
      <div className="game-end-card" data-won={won || undefined}>
        <span className="game-end-icon" aria-hidden="true">
          <Icon name={won ? 'trophy' : timeUp ? 'flag' : 'swords'} />
        </span>
        <h2>{won ? 'Victoire !' : timeUp ? 'La partie est terminée' : 'Défaite'}</h2>
        <p className="game-end-what">
          {victory
            ? `${VICTORY_TEXTS[victory].name} : ${outcome.winners.join(', ')}`
            : 'Le temps est écoulé, sans vainqueur.'}
        </p>
        {victory && <p className="muted">{VICTORY_TEXTS[victory].rule}</p>}
        <p className="muted">
          {won
            ? 'Votre nom restera dans les chroniques du royaume.'
            : 'La partie se consulte encore, sans plus se jouer.'}
        </p>
        <div className="row game-end-actions">
          <Link href="/ranking" className="button" onClick={close}>
            Voir le classement
          </Link>
          <Link href="/parties" className="button ghost" onClick={close}>
            Retour au salon
          </Link>
          <button type="button" className="ghost" onClick={close}>
            Fermer
          </button>
        </div>
      </div>
    </div>
  )
}
