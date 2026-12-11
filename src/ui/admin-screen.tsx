'use client'
import { type FormEvent, useCallback, useEffect, useState } from 'react'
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
}

/** Parties : leur état, et leur clôture par un administrateur. */
function GamesSection() {
  const [games, setGames] = useState<AdminGame[] | null>(null)
  const [message, setMessage] = useState<string | null>(null)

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
                {game.status !== 'ended' && (
                  <span className="row">
                    <button type="button" className="ghost" onClick={() => repair(game)}>
                      Réparer une conquête
                    </button>
                    <button type="button" className="danger" onClick={() => end(game)}>
                      Clore
                    </button>
                  </span>
                )}
              </div>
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
