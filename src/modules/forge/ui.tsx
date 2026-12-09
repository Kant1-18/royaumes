'use client'
import { hc } from 'hono/client'
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { useChannel } from '@/platform/realtime/use-channel'
import { Affordability, affordable, Cost } from '@/ui/cost'
import { Entity } from '@/ui/entity'
import { AnimatedNumber, AnimatePresence, motion, Reveal, rise, SPRING, stagger } from '@/ui/motion'
import { useResources } from '@/ui/resources'
import { type ForgeJob, ForgeScene } from '@/ui/scene'
import { look } from '@/ui/theme'
import type { ForgeApi } from './api'
import {
  forgeChannel,
  type OrderView,
  type OrderViewStatus,
  PAYMENT_TIMEOUT_MS,
  RECIPE_CATALOG,
  RECIPES,
  type Recipe,
  type WorkshopError,
  type WorkshopView,
} from './contracts'

/** Client HTTP typé, déduit de la sous-application Hono du module. */
const client = hc<ForgeApi>('/api/forge')

/** Libellé affiché pour chaque état de la connexion temps réel. */
const STATUS_LABELS = {
  connecting: 'Connexion...',
  open: 'Temps réel connecté',
  reconnecting: 'Reconnexion...',
} as const

/**
 * Inventaire d'objets d'un joueur, par recette, tenu à jour par le canal de son atelier.
 * C'est la lecture offerte aux écrans des autres modules, comme le Marché : la route, le
 * client et le canal de la Forge restent ainsi l'affaire de la Forge. La fonction renvoyée
 * relit l'inventaire, par exemple après un échange.
 */
export function useInventory(userId: string) {
  const [inventory, setInventory] = useState<Record<string, number>>({})

  const refresh = useCallback(async () => {
    const res = await client.index.$get()
    if (res.ok) setInventory((await res.json()).view.inventory)
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])
  useChannel(forgeChannel(userId), refresh)

  return { inventory, refresh }
}

/** Libellé de chaque état d'une commande. */
const ORDER_STATUS: Record<OrderViewStatus, string> = {
  paying: 'Paiement en cours',
  forging: 'En fabrication',
  forged: 'Forgé',
  failed: 'Échouée : stock insuffisant',
  cancelled: 'Annulée',
  expired: 'Expirée : paiement sans réponse',
}

/** Message affiché au joueur pour chaque erreur. */
const ERRORS: Record<WorkshopError['code'] | 'INVALID_INPUT', string> = {
  INVALID_INPUT: 'Saisie invalide.',
  UNKNOWN_RECIPE: 'Recette inconnue.',
  ORDER_EXISTS: 'Commande déjà passée.',
  FORGE_NOT_BUILT: "La forge de votre village n'est pas construite.",
  CAPACITY_REACHED: "L'atelier est complet.",
  ORDER_NOT_FOUND: 'Commande introuvable.',
  NOT_CANCELLABLE: 'Seule une fabrication en cours peut être annulée.',
}

/** Durée restante, au format « 2 h 05 min 30 s », « 1 min 05 s » ou « 12 s ». */
function remaining(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const pad = (n: number) => String(n).padStart(2, '0')
  if (hours > 0) return `${hours} h ${pad(minutes)} min ${pad(seconds % 60)} s`
  return minutes > 0 ? `${minutes} min ${pad(seconds % 60)} s` : `${seconds % 60} s`
}

/** Avancement d'une fabrication, de 0 à 1, d'après le temps restant et sa durée. */
const progressOf = (left: number, duration: number) => Math.min(1, Math.max(0, 1 - left / duration))

/** Libellés des objets, affichés par la scène 3D. */
const LABELS = Object.fromEntries(RECIPES.map((recipe) => [recipe, look(recipe).label]))

/** Ressources restituées, pour une commande annulée ou expirée : « 30 bois, 10 pierre ». */
function refundText(order: OrderView) {
  return Object.entries(order.refund ?? {})
    .map(([resource, amount]) => `${amount} ${look(resource).label.toLowerCase()}`)
    .join(', ')
}

/** Compte rendu d'une commande, à partir de sa vue renvoyée par l'API. */
function outcomeOf(order: OrderView): string {
  if (order.status === 'cancelled') {
    return `${look(order.recipe).label} annulée : ${refundText(order)} restitués au village.`
  }
  if (order.status === 'failed' && order.missing) {
    const missing = Object.entries(order.missing)
      .map(([resource, amount]) => `${amount} ${look(resource).label.toLowerCase()}`)
      .join(', ')
    return `Paiement refusé : il vous manque ${missing}.`
  }
  return `${look(order.recipe).label} : ${ORDER_STATUS[order.status].toLowerCase()}.`
}

/** Écran de la Forge : recettes, commandes en cours, inventaire et historique de l'atelier. */
export function ForgeScreen({ userId }: { userId: string }) {
  const [view, setView] = useState<WorkshopView | undefined>(undefined)
  // Écart entre l'horloge du serveur et celle du navigateur, mesuré à chaque vue reçue :
  // les échéances, fixées par le serveur, sont comparées à l'heure du serveur.
  const [offset, setOffset] = useState(0)
  const [tick, setTick] = useState(() => Date.now())
  const { stock, rates } = useResources()
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)
  const now = tick + offset

  const show = useCallback((next: WorkshopView) => {
    setView(next)
    setOffset(next.asOf - Date.now())
  }, [])

  // REQUÊTE : la consultation distribue la boîte d'envoi, puis renvoie la vue de l'atelier.
  const refresh = useCallback(async () => {
    const res = await client.index.$get()
    if (res.ok) show((await res.json()).view)
  }, [show])

  useEffect(() => {
    refresh()
  }, [refresh])

  // TEMPS RÉEL : chaque événement de l'atelier (paiement, annulation, objet échangé au
  // Marché, action d'un autre onglet) est annoncé par le canal, et la vue est relue.
  const status = useChannel(forgeChannel(userId), refresh)

  // Le temps restant est recalculé chaque seconde, sans interroger le serveur.
  useEffect(() => {
    const timer = setInterval(() => setTick(Date.now()), 1_000)
    return () => clearInterval(timer)
  }, [])

  // Une échéance atteinte ne produit aucun événement : la fin d'une fabrication, ou d'un
  // délai de paiement, est relue par l'écran lui-même.
  const due = view?.orders.some(
    (order) =>
      (order.status === 'forging' && order.readyAt !== null && now >= order.readyAt) ||
      (order.status === 'paying' && now >= order.placedAt + PAYMENT_TIMEOUT_MS),
  )
  useEffect(() => {
    if (due) refresh()
  }, [due, refresh])

  // COMMANDES : chaque réponse contient la vue de l'atelier, ou une erreur.
  async function handle(res: Response) {
    const body = (await res.json()) as
      | { orderId: string; view: WorkshopView }
      | { error: { code: keyof typeof ERRORS } }
    if ('error' in body) {
      setMessage({ text: ERRORS[body.error.code] ?? 'Erreur.', error: true })
      return
    }
    show(body.view)
    const order = body.view.orders.find((o) => o.orderId === body.orderId)
    if (order) setMessage({ text: outcomeOf(order), error: order.status === 'failed' })
  }

  const forge = async (recipe: Recipe) => handle(await client.orders.$post({ json: { recipe } }))
  const cancel = async (orderId: string) =>
    handle(await client.orders[':orderId'].cancel.$post({ param: { orderId } }))

  // Fabrications illustrées par la scène 3D : l'avancement est déduit de l'échéance.
  const jobs: ForgeJob[] = (view?.orders ?? []).flatMap((order): ForgeJob[] => {
    if (order.status === 'forging') {
      const duration = RECIPE_CATALOG[order.recipe].durationMs
      const left = order.readyAt === null ? duration : order.readyAt - now
      return [
        {
          id: order.orderId,
          recipe: order.recipe,
          status: 'forging' as const,
          progress: progressOf(left, duration),
        },
      ]
    }
    if (order.status === 'paying')
      return [{ id: order.orderId, recipe: order.recipe, status: 'paying' as const, progress: 0 }]
    return []
  })

  const title = (
    <div className="screen-head">
      <div>
        <span className="eyebrow">Atelier du royaume</span>
        <h1>
          <Entity kind="forge" /> Forge
        </h1>
      </div>
      <span className="row">
        {view && view.capacity > 0 && (
          <span className="badge" data-tone={view.busy >= view.capacity ? 'hard' : 'ok'}>
            Atelier : {view.busy} / {view.capacity}
          </span>
        )}
        <span className="status" data-status={status}>
          {STATUS_LABELS[status]}
        </span>
      </span>
    </div>
  )

  // Chargement en cours.
  if (!view) return title

  const scene = (
    <ForgeScene
      capacity={view.capacity}
      jobs={jobs}
      inventory={view.inventory}
      recipes={RECIPES}
      labels={LABELS}
      top={
        view.capacity > 0 ? (
          <span className="hint">Glissez pour tourner autour de l'atelier</span>
        ) : undefined
      }
    />
  )

  // Forge non construite : le joueur est renvoyé vers son village.
  if (view.capacity === 0) {
    return (
      <>
        {title}
        {scene}
        <Reveal className="panel" delay={0.1} label="Forge à construire">
          <p>
            Le four est éteint. Construisez la forge de votre <Link href="/village">village</Link>{' '}
            pour fabriquer des objets. Chaque niveau de la forge permet une fabrication simultanée
            de plus.
          </p>
        </Reveal>
      </>
    )
  }

  const full = view.busy >= view.capacity
  const active = view.orders.filter((o) => o.status === 'paying' || o.status === 'forging')
  const done = view.orders.filter((o) => o.status !== 'paying' && o.status !== 'forging')
  const owned = RECIPES.filter((recipe) => view.inventory[recipe] > 0)

  return (
    <>
      {title}
      {scene}

      <section className="panel" aria-label="Recettes">
        <h2>Recettes</h2>
        <motion.div className="recipes" variants={stagger} initial="hidden" animate="show">
          {RECIPES.map((recipe) => (
            <motion.article
              key={recipe}
              className="recipe panel"
              variants={rise}
              whileHover={{ y: -4 }}
            >
              <header>
                <span className="recipe-icon" aria-hidden="true">
                  <Entity kind={recipe} />
                </span>
                <div>
                  <h3>{look(recipe).label}</h3>
                  <span className="muted">{remaining(RECIPE_CATALOG[recipe].durationMs)}</span>
                </div>
              </header>
              <div className="cost-block">
                <Cost cost={RECIPE_CATALOG[recipe].cost} stock={stock} />
                <Affordability cost={RECIPE_CATALOG[recipe].cost} stock={stock} rates={rates} />
              </div>
              <motion.button
                type="button"
                disabled={
                  full || (stock !== null && !affordable(RECIPE_CATALOG[recipe].cost, stock))
                }
                onClick={() => forge(recipe)}
                whileTap={full ? undefined : { scale: 0.95 }}
              >
                {full ? 'Atelier complet' : 'Forger'}
              </motion.button>
            </motion.article>
          ))}
        </motion.div>
      </section>
      <AnimatePresence mode="wait">
        {message && (
          <motion.p
            key={message.text}
            className={message.error ? 'error' : 'muted'}
            role="status"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            {message.text}
          </motion.p>
        )}
      </AnimatePresence>

      <div className="duo">
        <section className="panel" aria-label="Fabrications en cours">
          <h2>En cours</h2>
          {active.length === 0 && <p className="muted">Aucune fabrication en cours.</p>}
          <ul className="offers">
            <AnimatePresence initial={false}>
              {active.map((order) => {
                const duration = RECIPE_CATALOG[order.recipe].durationMs
                const progress =
                  order.status === 'forging' && order.readyAt !== null
                    ? progressOf(order.readyAt - now, duration)
                    : 0
                return (
                  <motion.li
                    key={order.orderId}
                    layout
                    initial={{ opacity: 0, x: -12 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 12 }}
                    transition={SPRING}
                    className="job"
                  >
                    <Entity kind={order.recipe} showLabel />
                    <span className="muted">
                      {order.status === 'forging' && order.readyAt !== null
                        ? `Prêt dans ${remaining(order.readyAt - now)}`
                        : ORDER_STATUS[order.status]}
                    </span>
                    {order.status === 'forging' && (
                      <button type="button" onClick={() => cancel(order.orderId)}>
                        Annuler
                      </button>
                    )}
                    <span className="progress" data-status={order.status}>
                      <motion.span
                        animate={{ scaleX: order.status === 'paying' ? 1 : progress }}
                        transition={{ duration: 1, ease: 'linear' }}
                      />
                    </span>
                  </motion.li>
                )
              })}
            </AnimatePresence>
          </ul>
        </section>

        <section className="panel" aria-label="Inventaire">
          <h2>Inventaire</h2>
          <div className="costs">
            <AnimatePresence initial={false}>
              {owned.map((recipe) => (
                <motion.span
                  key={recipe}
                  className="cost"
                  layout
                  initial={{ scale: 0.6, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={SPRING}
                >
                  <Entity kind={recipe} showLabel /> ×{' '}
                  <AnimatedNumber value={view.inventory[recipe]} />
                </motion.span>
              ))}
            </AnimatePresence>
            {owned.length === 0 && <span className="muted">Aucun objet forgé.</span>}
          </div>
        </section>
      </div>

      <details className="panel fold">
        <summary>
          <h2>Historique</h2>
          <span className="badge">{done.length}</span>
        </summary>
        {done.length === 0 && <p className="muted">Aucune commande terminée.</p>}
        <ul className="offers">
          <AnimatePresence initial={false}>
            {done.map((order) => (
              <motion.li
                key={order.orderId}
                layout
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={SPRING}
              >
                <Entity kind={order.recipe} showLabel />
                <span
                  className="badge"
                  data-tone={
                    order.status === 'forged'
                      ? 'ok'
                      : order.status === 'failed'
                        ? 'danger'
                        : undefined
                  }
                >
                  {ORDER_STATUS[order.status]}
                  {order.refund && ` (${refundText(order)} restitués)`}
                </span>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      </details>
    </>
  )
}
