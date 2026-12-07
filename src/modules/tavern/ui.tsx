'use client'
import { hc } from 'hono/client'
import { type CSSProperties, type FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { useChannel } from '@/platform/realtime/use-channel'
import { Entity } from '@/ui/entity'
import { AnimatePresence, motion, SPRING } from '@/ui/motion'
import { patronLook, type TavernPatron, TavernScene } from '@/ui/scene'
import type { TavernApi } from './api'
import {
  HEARTBEAT_MS,
  MESSAGE_MAX_LENGTH,
  type MessageError,
  type PresentPlayer,
  TAVERN_CHANNEL,
  type TavernMessage,
} from './contracts'

/** Client HTTP typé, déduit de la sous-application Hono du module. */
const client = hc<TavernApi>('/api/tavern')

/** Libellé affiché pour chaque état de la connexion temps réel. */
const STATUS_LABELS = {
  connecting: 'Connexion...',
  open: 'Temps réel connecté',
  reconnecting: 'Reconnexion...',
} as const

/** Message affiché au joueur pour chaque erreur. */
function errorText(error: MessageError | { code: 'INVALID_INPUT' }): string {
  switch (error.code) {
    case 'EMPTY_MESSAGE':
      return 'Le message est vide.'
    case 'MESSAGE_TOO_LONG':
      return `Le message dépasse ${error.max} caractères.`
    case 'TOO_MANY_MESSAGES':
      return `Trop de messages : patientez ${Math.ceil(error.retryAfterMs / 1000)} secondes.`
    case 'INVALID_INPUT':
      return 'Saisie invalide.'
  }
}

/** Ajoute des messages à la liste, sans doublon, dans l'ordre de leurs identifiants. */
function merge(current: TavernMessage[], added: TavernMessage[]): TavernMessage[] {
  const byId = new Map(current.map((message) => [message.id, message]))
  for (const message of added) byId.set(message.id, message)
  return [...byId.values()].sort((a, b) => a.id - b.id)
}

/**
 * Départ en cours de transmission. Un signal de présence attend qu'il soit reçu : sans cela,
 * un joueur qui quitte la Taverne puis y revient aussitôt pourrait voir son départ arriver
 * au serveur après son nouveau signal, et disparaître de la liste des présents.
 */
let leaving: Promise<unknown> = Promise.resolve()

/** Signale le départ du joueur. L'option keepalive maintient la requête pendant la fermeture de l'onglet. */
function leave() {
  leaving = fetch('/api/tavern/presence/leave', { method: 'POST', keepalive: true }).catch(() => {})
}

/** Heure d'un message, au format local. */
const timeOf = (at: number) =>
  new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })

/** Écran de la Taverne : salon de discussion et joueurs présents. */
export function TavernScreen({ userId }: { userId: string }) {
  const [messages, setMessages] = useState<TavernMessage[]>([])
  const [players, setPlayers] = useState<PresentPlayer[]>([])
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)

  // REQUÊTE : les derniers messages.
  const refresh = useCallback(async () => {
    const res = await client.messages.$get()
    if (!res.ok) return
    const latest = (await res.json()).messages
    setMessages((current) => merge(current, latest))
  }, [])

  // TEMPS RÉEL : chaque nouveau message est reçu avec son contenu, et ajouté à la liste.
  const status = useChannel(TAVERN_CHANNEL, (event) => {
    setMessages((current) => merge(current, [event.data as unknown as TavernMessage]))
  })

  // À chaque ouverture du canal, y compris après une reconnexion, l'historique est relu :
  // un message publié avant l'abonnement, ou pendant une interruption, n'est pas transmis
  // par le canal, qui ne diffuse que les messages à venir.
  useEffect(() => {
    if (status === 'open') refresh()
  }, [status, refresh])

  // PRÉSENCE : un signal immédiat, puis un signal régulier tant que la page est affichée.
  // Le départ est signalé lorsque le joueur quitte la page ou ferme l'onglet.
  useEffect(() => {
    const beat = async () => {
      await leaving
      const res = await client.presence.$post()
      if (res.ok) setPlayers((await res.json()).players)
    }
    beat()
    const timer = setInterval(beat, HEARTBEAT_MS)
    window.addEventListener('pagehide', leave)
    return () => {
      clearInterval(timer)
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [])

  // COMMANDE : publication d'un message.
  async function send(event: FormEvent) {
    event.preventDefault()
    const res = await client.messages.$post({ json: { body: draft } })
    const body = await res.json()
    if ('error' in body) {
      setError(errorText(body.error as MessageError))
    } else {
      setError(null)
      setDraft('')
      setMessages((current) => merge(current, [body.message]))
    }
  }

  // Scène 3D : chaque présent, avec son dernier message.
  const patrons: TavernPatron[] = players.map((player) => {
    const last = messages.findLast((message) => message.authorId === player.id)
    return {
      id: player.id,
      name: player.name,
      me: player.id === userId,
      said: last && { id: last.id, body: last.body },
    }
  })

  // La liste des messages défile jusqu'au plus récent.
  const list = useRef<HTMLUListElement>(null)
  const count = messages.length
  useEffect(() => {
    if (count > 0) list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' })
  }, [count])

  return (
    <>
      <div className="screen-head">
        <div>
          <span className="eyebrow">Au coin du feu</span>
          <h1>
            <Entity kind="tavern" /> Taverne
          </h1>
        </div>
        <span className="row">
          <span className="badge">
            {players.length} présent{players.length > 1 ? 's' : ''}
          </span>
          <span className="status" data-status={status}>
            {STATUS_LABELS[status]}
          </span>
        </span>
      </div>

      <TavernScene
        patrons={patrons}
        top={<span className="hint">Survolez un joueur pour voir son nom</span>}
      />

      <div className="tavern">
        <section className="panel" aria-label="Messages">
          {messages.length === 0 && <p className="muted">Aucun message pour le moment.</p>}
          <ul className="messages" ref={list}>
            <AnimatePresence initial={false}>
              {messages.map((message) => (
                <motion.li
                  key={message.id}
                  data-mine={message.authorId === userId || undefined}
                  initial={{ opacity: 0, y: 10, scale: 0.92 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={SPRING}
                >
                  <span className="muted">{timeOf(message.postedAt)}</span>{' '}
                  <strong>{message.authorName}</strong> {message.body}
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          <form className="row" onSubmit={send}>
            <input
              aria-label="Votre message"
              value={draft}
              maxLength={MESSAGE_MAX_LENGTH * 2}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Votre message"
              style={{ flex: 1 }}
            />
            <motion.button type="submit" whileHover={{ y: -2 }} whileTap={{ scale: 0.95 }}>
              Envoyer
            </motion.button>
          </form>
          <AnimatePresence>
            {error && (
              <motion.p
                className="error"
                role="alert"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                {error}
              </motion.p>
            )}
          </AnimatePresence>
        </section>

        <section className="panel" aria-label="Joueurs présents">
          <h2>Présents</h2>
          <ul className="presence">
            <AnimatePresence initial={false}>
              {players.map((player) => (
                <motion.li
                  key={player.id}
                  layout
                  data-me={player.id === userId || undefined}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 10 }}
                  transition={SPRING}
                >
                  <span
                    className="avatar"
                    aria-hidden="true"
                    style={
                      {
                        '--tone': patronLook(player.id, player.id === userId).tunic,
                      } as CSSProperties
                    }
                  >
                    {player.name.slice(0, 1).toUpperCase()}
                  </span>
                  {player.name}
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </section>
      </div>
    </>
  )
}
