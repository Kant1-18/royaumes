'use client'
import { hc } from 'hono/client'
import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react'
import { useChannel } from '@/platform/realtime/use-channel'
import { Entity } from '@/ui/entity'
import { AnimatedNumber, AnimatePresence, motion, Reveal, rise, SPRING, stagger } from '@/ui/motion'
import { VillageScene } from '@/ui/scene'
import { look } from '@/ui/theme'
import type { RealmApi } from './api'
import {
  BUILDINGS,
  type Building,
  type DomainError,
  MAX_LEVEL,
  RESOURCES,
  type Stock,
  stockAt,
  type VillageView,
  villageChannel,
} from './contracts'

/** Client HTTP typé, déduit de la sous-application Hono du module. */
const client = hc<RealmApi>('/api/realm')

/** Erreurs que l'API peut renvoyer : erreurs métier et erreur de validation. */
type ApiError = { code: DomainError['code'] | 'INVALID_INPUT'; message?: string }

/** Message affiché au joueur pour chaque erreur. */
const ERRORS: Record<ApiError['code'], string> = {
  INVALID_INPUT: 'Saisie invalide.',
  ALREADY_FOUNDED: 'Village déjà fondé.',
  NOT_FOUNDED: "Aucun village pour l'instant.",
  MAX_LEVEL_REACHED: 'Niveau maximum atteint.',
  INSUFFICIENT_RESOURCES: 'Ressources insuffisantes.',
}

/** Indique si le stock couvre un coût ; faux si le coût est absent (niveau maximal). */
function canAfford(stock: Stock, cost: Partial<Stock> | null) {
  return !!cost && Object.entries(cost).every(([r, n]) => stock[r as keyof Stock] >= (n ?? 0))
}

/** Rôle de chaque bâtiment, rappelé sur sa fiche. */
const DESCRIPTIONS: Record<Building, string> = {
  sawmill: 'Produit du bois',
  quarry: 'Produit de la pierre',
  mine: "Produit de l'or",
  forge: "Ouvre l'atelier de la Forge",
}

/** Village vierge, montré avant la fondation. */
const EMPTY_LEVELS: Record<Building, number> = { sawmill: 0, quarry: 0, mine: 0, forge: 0 }

/** Libellé affiché pour chaque état de la connexion temps réel. */
const STATUS_LABELS = {
  connecting: 'Connexion...',
  open: 'Temps réel connecté',
  reconnecting: 'Reconnexion...',
} as const

/** Écran du Village : fondation, stock et bâtiments, mis à jour en temps réel. */
export function VillageScreen({ userId }: { userId: string }) {
  // undefined : chargement en cours ; null : aucun village fondé.
  const [view, setView] = useState<VillageView | null | undefined>(undefined)
  const [now, setNow] = useState(() => Date.now())
  const [error, setError] = useState<string | null>(null)
  // Bâtiment mis en avant, dans la scène 3D comme dans la liste.
  const [selected, setSelected] = useState<Building | null>(null)
  const cards = useRef<Partial<Record<Building, HTMLElement | null>>>({})
  // Un clic dans la scène 3D amène la fiche du bâtiment à l'écran.
  function select(building: Building) {
    setSelected(building)
    cards.current[building]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  // REQUÊTE : lecture de la vue du village.
  const refresh = useCallback(async () => {
    const res = await client.village.$get()
    if (res.ok) setView((await res.json()).view)
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  // TEMPS RÉEL : chaque événement du village, y compris s'il provient d'un autre onglet
  // ou d'un autre appareil, provoque une relecture de la vue.
  const status = useChannel(villageChannel(userId), refresh)

  // Le stock est extrapolé localement deux fois par seconde, sans interroger le serveur.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [])

  // COMMANDES : chaque réponse contient la vue à jour, ou une erreur.
  async function found(name: string) {
    const res = await client.village.$post({ json: { name } })
    handle(await res.json())
  }
  async function upgrade(building: Building) {
    const res = await client.village.upgrade.$post({ json: { building } })
    handle(await res.json())
  }
  function handle(body: { view: VillageView } | { error: ApiError }) {
    if ('error' in body) {
      setError(ERRORS[body.error.code])
    } else {
      setError(null)
      setView(body.view)
    }
  }

  const title = (
    <div className="screen-head">
      <div>
        <span className="eyebrow">Votre royaume</span>
        <h1>
          <Entity kind="village" /> {view?.name ?? 'Royaumes'}
        </h1>
      </div>
      <span className="status" data-status={status}>
        {STATUS_LABELS[status]}
      </span>
    </div>
  )

  // Chargement en cours.
  if (view === undefined) return title

  // Aucun village : formulaire de fondation, devant une île encore vierge.
  if (view === null) {
    return (
      <>
        {title}
        <VillageScene
          levels={EMPTY_LEVELS}
          overlay={<span className="hint">Une île vous attend. Glissez pour l'explorer.</span>}
        />
        <Reveal className="panel found" delay={0.15} label="Fondation">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              found(String(new FormData(e.currentTarget).get('name')))
            }}
          >
            <h2>Fondez votre village</h2>
            <label htmlFor="name">Nommez votre village</label>
            <input id="name" name="name" required minLength={2} maxLength={30} />
            <motion.button type="submit" whileHover={{ y: -2 }} whileTap={{ scale: 0.96 }}>
              Fonder
            </motion.button>
            {error && <p className="error">{error}</p>}
          </form>
        </Reveal>
      </>
    )
  }

  // Village fondé : stock extrapolé à l'instant courant, puis bâtiments.
  const stock = stockAt(view, now)
  const labels = Object.fromEntries(BUILDINGS.map((b) => [b, look(b).label]))
  return (
    <>
      {title}
      <motion.section
        className="stock"
        aria-label="Ressources"
        variants={stagger}
        initial="hidden"
        animate="show"
        style={{ marginTop: 16 }}
      >
        {RESOURCES.map((r) => (
          <motion.div
            key={r}
            className="resource"
            variants={rise}
            style={{ '--tone': `var(--${r})` } as CSSProperties}
          >
            <span className="icon" aria-hidden="true">
              {look(r).glyph}
            </span>
            <span className="value">
              <span className="sr-only">{look(r).label} : </span>
              <AnimatedNumber value={stock[r]} />
            </span>
            <span className="rate">
              <b>+{view.ratesPerMinute[r]}</b> / min
            </span>
          </motion.div>
        ))}
      </motion.section>

      <VillageScene
        name={view.name}
        levels={view.levels}
        labels={labels}
        selected={selected}
        onSelect={(b) => select(b as Building)}
        overlay={
          <>
            <span className="hint">
              Glissez pour pivoter · molette pour zoomer · cliquez un bâtiment
            </span>
            {selected && (
              <motion.button
                type="button"
                className="ghost"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                onClick={() => setSelected(null)}
              >
                Vue d'ensemble
              </motion.button>
            )}
          </>
        }
      />

      <section className="panel" aria-label="Bâtiments">
        <h2>Bâtiments</h2>
        <motion.div className="buildings" variants={stagger} initial="hidden" animate="show">
          {BUILDINGS.map((b) => {
            const cost = view.nextCosts[b]
            const level = view.levels[b]
            return (
              <motion.article
                key={b}
                ref={(node: HTMLElement | null) => {
                  cards.current[b] = node
                }}
                className="building"
                data-selected={selected === b}
                variants={rise}
                whileHover={{ y: -4 }}
                layout
                onClick={() => setSelected(b)}
              >
                <header>
                  <span className="row" style={{ gap: 10 }}>
                    <span className="b-icon" aria-hidden="true">
                      {look(b).glyph}
                    </span>
                    <span>
                      <span className="b-name">{look(b).label}</span>
                      <p className="b-desc">{DESCRIPTIONS[b]}</p>
                    </span>
                  </span>
                  <AnimatePresence mode="popLayout">
                    <motion.span
                      key={level}
                      className="badge"
                      initial={{ scale: 1.6, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.6, opacity: 0 }}
                      transition={SPRING}
                    >
                      {level === 0 ? 'À bâtir' : `Niv. ${level}`}
                    </motion.span>
                  </AnimatePresence>
                </header>
                <meter className="sr-only" min={0} max={MAX_LEVEL} value={level}>
                  Niveau {level} sur {MAX_LEVEL}
                </meter>
                <div className="pips" aria-hidden="true">
                  {Array.from({ length: MAX_LEVEL }, (_, i) => (
                    <motion.span
                      // biome-ignore lint/suspicious/noArrayIndexKey: les crans sont fixes et ordonnés.
                      key={i}
                      data-on={i < level}
                      initial={false}
                      animate={i < level ? { scaleY: [1, 1.8, 1] } : { scaleY: 1 }}
                      transition={{ duration: 0.4, delay: i * 0.02 }}
                    />
                  ))}
                </div>
                <footer>
                  <span className="costs">
                    {cost ? (
                      Object.entries(cost).map(([r, n]) => (
                        <span
                          key={r}
                          className="cost"
                          data-missing={stock[r as keyof Stock] < (n ?? 0)}
                        >
                          <Entity kind={r} /> {n}
                        </span>
                      ))
                    ) : (
                      <span className="badge" data-tone="ok">
                        Niveau maximum
                      </span>
                    )}
                  </span>
                  <motion.button
                    type="button"
                    disabled={!canAfford(stock, cost)}
                    whileTap={{ scale: 0.94 }}
                    onClick={(e) => {
                      e.stopPropagation()
                      setSelected(b)
                      upgrade(b)
                    }}
                  >
                    {level === 0 ? 'Construire' : 'Améliorer'}
                  </motion.button>
                </footer>
              </motion.article>
            )
          })}
        </motion.div>
        <AnimatePresence>
          {error && (
            <motion.p
              className="error"
              role="status"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
            >
              {error}
            </motion.p>
          )}
        </AnimatePresence>
      </section>
    </>
  )
}
