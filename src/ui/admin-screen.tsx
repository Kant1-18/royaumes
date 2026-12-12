'use client'
import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { VICTORIES, VICTORY_TEXTS, type Victory } from '@/modules/games/contracts'
import type { AccountSummary } from '@/platform/auth/port'

/** Caractères des mots de passe générés : sans ceux qui se confondent (0/O, 1/l/I). */
const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** Mot de passe aléatoire de 14 caractères, tiré par le générateur cryptographique. */
function generatePassword(length = 14) {
  const bytes = crypto.getRandomValues(new Uint32Array(length))
  return Array.from(bytes, (n) => ALPHABET[n % ALPHABET.length]).join('')
}

/** Réponse d'erreur de l'API, lue sans faire échouer l'écran. */
async function errorOf(res: Response) {
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } }
  return body.error?.message ?? `Erreur ${res.status}`
}

/**
 * Back-office des administrateurs : les parties (état, clôture) et les
 * comptes des joueurs (mot de passe choisi par l'administrateur, rôle, suppression).
 */
export function AdminScreen({ userId }: { userId: string }) {
  return (
    <>
      <h1>Administration</h1>
      <GamesSection />
      <UsersSection userId={userId} />
    </>
  )
}

/** Partie telle que le back-office la présente. */
interface AdminGame {
  id: string
  name: string
  status: 'open' | 'running' | 'ended'
  players: number
  maxPlayers: number
  endsAt: number
  victories: Victory[]
}

/** Date au format d'un champ datetime-local, à l'heure locale. */
const localInput = (at: number) => {
  const d = new Date(at)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Réglages d'une partie en cours : nom, seigneurs au plus, fin prévue, victoires. */
function GameSettings({ game, onDone }: { game: AdminGame; onDone: (message: string) => void }) {
  const [name, setName] = useState(game.name)
  const [maxPlayers, setMaxPlayers] = useState(game.maxPlayers)
  const [endsAt, setEndsAt] = useState(localInput(game.endsAt))
  const [victories, setVictories] = useState<Victory[]>(game.victories)
  const [error, setError] = useState<string | null>(null)

  async function save(event: FormEvent) {
    event.preventDefault()
    const res = await fetch(`/api/admin/games/${encodeURIComponent(game.id)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, maxPlayers, endsAt: new Date(endsAt).getTime(), victories }),
    })
    if (res.ok) onDone(`Réglages de « ${name} » enregistrés.`)
    else {
      const body = (await res.json().catch(() => ({}))) as { error?: { code?: string } }
      setError(
        {
          FULL: 'Plus de seigneurs jouent déjà que ce nombre.',
          INVALID: 'La fin prévue doit être dans le futur.',
          ENDED: 'La partie est terminée.',
          INVALID_INPUT: 'Saisie invalide.',
        }[body.error?.code ?? ''] ?? 'Réglage refusé.',
      )
    }
  }

  return (
    <form className="create-form game-settings" onSubmit={save}>
      <label>
        Nom{' '}
        <input
          value={name}
          minLength={2}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        Seigneurs au plus{' '}
        <input
          type="number"
          min={Math.max(2, game.players)}
          max={16}
          value={maxPlayers}
          onChange={(e) => setMaxPlayers(Number(e.target.value))}
        />
      </label>
      <label>
        Fin prévue{' '}
        <input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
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
      <button type="submit" disabled={victories.length === 0 || name.trim().length < 2}>
        Enregistrer
      </button>
      {error && (
        <p className="error" role="status">
          {error}
        </p>
      )}
    </form>
  )
}

/** Parties : leur état, et leur clôture par un administrateur. */
function GamesSection() {
  const [games, setGames] = useState<AdminGame[] | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch('/api/games')
    if (res.ok) setGames(((await res.json()) as { games: AdminGame[] }).games)
  }, [])
  useEffect(() => {
    load()
  }, [load])

  async function end(game: AdminGame) {
    const sure = window.confirm(
      `Clore la partie « ${game.name} » ?\n\nElle passera en consultation seule, sans vainqueur.`,
    )
    if (!sure) return
    const res = await fetch(`/api/admin/games/${encodeURIComponent(game.id)}/end`, {
      method: 'POST',
    })
    setMessage(res.ok ? `Partie « ${game.name} » close.` : await errorOf(res))
    load()
  }

  async function remove(game: AdminGame) {
    const sure = window.confirm(
      `Supprimer la partie terminée « ${game.name} » ?\n\nElle disparaîtra du salon et des archives des joueurs. C'est définitif.`,
    )
    if (!sure) return
    const res = await fetch(`/api/admin/games/${encodeURIComponent(game.id)}`, {
      method: 'DELETE',
    })
    setMessage(res.ok ? `Partie « ${game.name} » supprimée.` : await errorOf(res))
    load()
  }

  async function repair(game: AdminGame) {
    const site = window.prompt(
      `Partie « ${game.name} » : case du lieu conquis (capitale ou bourg), au format x-y.\n\nSes terres restées chez l’ancien seigneur passeront à celui qui le tient.`,
    )
    if (!site) return
    const res = await fetch(
      `/api/admin/games/${encodeURIComponent(game.id)}/repair-conquest/${encodeURIComponent(site.trim())}`,
      { method: 'POST' },
    )
    if (res.ok) {
      const { moved } = (await res.json()) as { moved: number }
      setMessage(
        `Conquête de ${site.trim()} réparée : ${moved} case${moved > 1 ? 's' : ''} transférée${moved > 1 ? 's' : ''}.`,
      )
    } else setMessage(await errorOf(res))
  }

  return (
    <section className="panel" aria-label="Parties">
      <h2>Parties</h2>
      {games?.length === 0 && <p className="muted">Aucune partie.</p>}
      <ul className="admin-users">
        {games
          ?.filter((game) => game.id !== 'archive')
          .map((game) => (
            <li key={game.id} className="admin-user">
              <div className="admin-user-head">
                <span>
                  <b>{game.name}</b> <span className="badge">{game.status}</span>
                  <br />
                  <span className="muted">
                    {game.players}/{game.maxPlayers} seigneurs · fin prévue le{' '}
                    {new Date(game.endsAt).toLocaleString('fr-FR')}
                  </span>
                </span>
                {game.status !== 'ended' ? (
                  <span className="row">
                    <button
                      type="button"
                      className="ghost"
                      aria-expanded={editing === game.id}
                      onClick={() => setEditing(editing === game.id ? null : game.id)}
                    >
                      Modifier
                    </button>
                    <button type="button" className="ghost" onClick={() => repair(game)}>
                      Réparer une conquête
                    </button>
                    <button type="button" className="danger" onClick={() => end(game)}>
                      Clore
                    </button>
                  </span>
                ) : (
                  <span className="row">
                    <button type="button" className="danger" onClick={() => remove(game)}>
                      Supprimer
                    </button>
                  </span>
                )}
              </div>
              {editing === game.id && game.status !== 'ended' && (
                <GameSettings
                  game={game}
                  onDone={(text) => {
                    setEditing(null)
                    setMessage(text)
                    load()
                  }}
                />
              )}
            </li>
          ))}
      </ul>
      {message && (
        <p className="muted" role="status">
          {message}
        </p>
      )}
    </section>
  )
}

/** Comptes des joueurs : recherche, et actions sur chacun. */
function UsersSection({ userId }: { userId: string }) {
  const [users, setUsers] = useState<AccountSummary[] | null>(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (q: string) => {
    const res = await fetch(`/api/admin/users?q=${encodeURIComponent(q)}`)
    if (!res.ok) {
      setError(await errorOf(res))
      return
    }
    setError(null)
    setUsers(((await res.json()) as { users: AccountSummary[] }).users)
  }, [])
  useEffect(() => {
    const timer = setTimeout(() => load(query), 250)
    return () => clearTimeout(timer)
  }, [query, load])

  return (
    <section className="panel" aria-label="Joueurs">
      <h2>Joueurs</h2>
      <input
        type="search"
        placeholder="Rechercher un nom ou une adresse"
        aria-label="Rechercher un joueur"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {error && <p className="error">{error}</p>}
      {users?.length === 0 && <p className="muted">Aucun compte.</p>}
      <ul className="admin-users">
        {users?.map((account) => (
          <UserRow
            key={account.id}
            account={account}
            self={account.id === userId}
            onChanged={() => load(query)}
          />
        ))}
      </ul>
    </section>
  )
}

/** Un compte : ses informations, et le choix d'un nouveau mot de passe à lui transmettre. */
function UserRow({
  account,
  self,
  onChanged,
}: {
  account: AccountSummary
  self: boolean
  onChanged: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  function openPassword() {
    setEditing(true)
    setMessage(null)
    setPassword(generatePassword())
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    const res = await fetch(`/api/admin/users/${encodeURIComponent(account.id)}/password`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password }),
    })
    setBusy(false)
    if (!res.ok) {
      setMessage({ ok: false, text: await errorOf(res) })
      return
    }
    setEditing(false)
    setMessage({
      ok: true,
      text: `Mot de passe changé, sessions fermées. À transmettre : ${password}`,
    })
    onChanged()
  }

  async function toggleAdmin() {
    const res = await fetch(`/api/admin/users/${encodeURIComponent(account.id)}/admin`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ isAdmin: !account.isAdmin }),
    })
    if (!res.ok) setMessage({ ok: false, text: await errorOf(res) })
    onChanged()
  }

  async function remove() {
    const sure = window.confirm(
      `Supprimer le compte de ${account.name} (${account.email}) ?\n\nSon compte et ses données ` +
        'personnelles sont effacés. Action définitive.',
    )
    if (!sure) return
    const res = await fetch(`/api/admin/users/${encodeURIComponent(account.id)}`, {
      method: 'DELETE',
    })
    if (!res.ok) setMessage({ ok: false, text: await errorOf(res) })
    onChanged()
  }

  return (
    <li className="admin-user">
      <div className="admin-user-head">
        <span>
          <b>{account.name}</b> {account.isAdmin && <span className="badge">Admin</span>}
          <br />
          <span className="muted">
            {account.email} · inscrit le {new Date(account.createdAt).toLocaleDateString('fr-FR')} ·{' '}
            {account.sessions} session{account.sessions > 1 ? 's' : ''}
          </span>
        </span>
        <span className="row">
          <button type="button" className="ghost" onClick={openPassword}>
            Nouveau mot de passe
          </button>
          {!self && (
            <>
              <button type="button" className="ghost" onClick={toggleAdmin}>
                {account.isAdmin ? 'Retirer admin' : 'Rendre admin'}
              </button>
              <button type="button" className="danger" onClick={remove}>
                Supprimer
              </button>
            </>
          )}
        </span>
      </div>
      {editing && (
        <form className="admin-password" onSubmit={savePassword}>
          <input
            aria-label={`Nouveau mot de passe de ${account.name}`}
            value={password}
            minLength={8}
            maxLength={128}
            required
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button type="button" className="ghost" onClick={() => setPassword(generatePassword())}>
            Générer
          </button>
          <button
            type="button"
            className="ghost"
            onClick={() => navigator.clipboard?.writeText(password)}
          >
            Copier
          </button>
          <button type="submit" disabled={busy || password.length < 8}>
            Enregistrer
          </button>
          <button type="button" className="ghost" onClick={() => setEditing(false)}>
            Annuler
          </button>
        </form>
      )}
      {message && (
        <p className={message.ok ? 'muted' : 'error'} role="status">
          {message.text}
        </p>
      )}
    </li>
  )
}
