'use client'
import { hc } from 'hono/client'
import Link from 'next/link'
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useInventory } from '@/modules/forge/ui'
import type { MapVillage } from '@/modules/map/contracts'
import { useWorldMap } from '@/modules/map/ui'
import { useChannel } from '@/platform/realtime/use-channel'
import { Entity } from '@/ui/entity'
import { AnimatedNumber, AnimatePresence, motion, Reveal, rise, SPRING, stagger } from '@/ui/motion'
import { VillageScene } from '@/ui/scene'
import { look } from '@/ui/theme'
import type { RealmApi } from './api'
import {
  type Army,
  armyAt,
  attackOf,
  BUILDINGS,
  type Building,
  type Campaign,
  carryOf,
  coordinatesOf,
  type DomainError,
  headcount,
  MAP_SIZE,
  MAX_BATCH,
  MAX_LEVEL,
  type RaidReport,
  RESOURCES,
  type Stock,
  stockAt,
  trainingCost,
  travelMs,
  UNIT_CATALOG,
  UNITS,
  type Unit,
  type VillageView,
  villageChannel,
  WARLORD_AURA,
  WARLORD_MAX,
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
  BARRACKS_REQUIRED: 'Votre caserne doit être améliorée pour entraîner cette unité.',
  INVALID_COUNT: `Choisissez entre 1 et ${MAX_BATCH} unités.`,
  EMPTY_ARMY: 'Choisissez au moins une unité à envoyer.',
  NOT_ENOUGH_UNITS: "Vous n'avez pas assez d'unités.",
  CANNOT_ATTACK_SELF: 'Vous ne pouvez pas attaquer votre propre village.',
  TARGET_NOT_FOUND: "Ce village n'existe plus.",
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
  farm: 'Produit de la nourriture',
  smelter: 'Produit du fer',
  barracks: 'Entraîne et accélère votre armée',
  wall: 'Renforce la défense du village',
}

/** Rôle de chaque unité, rappelé sur sa fiche. */
const UNIT_DESCRIPTIONS: Record<Unit, string> = {
  soldier: 'Robuste en défense, bon marché',
  spearman: 'Mur de piques : la défense la moins chère',
  archer: "Puissant à l'attaque, fragile",
  berserker: 'Frappe très fort, ne pare rien',
  knight: 'Rapide, fort et grand pilleur',
  guardian: 'Inébranlable derrière son bouclier',
  sapper: 'Chaque sapeur abat un niveau du rempart adverse',
  champion: "L'élite de l'armée, en attaque comme en défense",
  warlord: `+${Math.round(WARLORD_AURA * 100)} % à son armée (${WARLORD_MAX} au plus)`,
}

/** Quantité nulle de chaque sorte d'unités. */
const unitsOf = (n: number) => Object.fromEntries(UNITS.map((unit) => [unit, n])) as Army

/** Village vierge, montré avant la fondation. */
const EMPTY_LEVELS = Object.fromEntries(BUILDINGS.map((b) => [b, 0])) as Record<Building, number>

/** Durée lisible : « 1 min 05 s », ou « 12 s ». */
function duration(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(seconds / 60)
  return minutes > 0
    ? `${minutes} min ${String(seconds % 60).padStart(2, '0')} s`
    : `${seconds % 60} s`
}

/** Graduations de la barre de niveau, tous les dix niveaux. */
const TICKS = [10, 20, 30, 40, 50, 60, 70, 80, 90]

/** Paliers de couleur d'un bâtiment, tous les dix niveaux. */
const tierOf = (level: number) => Math.min(9, Math.floor(level / 10))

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
  useCampaignRefresh(view, now, refresh)

  // COMMANDES : chaque réponse contient la vue à jour, ou une erreur.
  async function found(name: string) {
    const res = await client.village.$post({ json: { name } })
    handle(await res.json())
  }
  async function upgrade(building: Building) {
    const res = await client.village.upgrade.$post({ json: { building } })
    handle(await res.json())
  }
  async function train(unit: Unit, count: number) {
    const res = await client.village.train.$post({ json: { unit, count } })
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
                      {level === 0 ? 'À bâtir' : `Niv. ${level} / ${MAX_LEVEL}`}
                    </motion.span>
                  </AnimatePresence>
                </header>
                <meter className="sr-only" min={0} max={MAX_LEVEL} value={level}>
                  Niveau {level} sur {MAX_LEVEL}
                </meter>
                <div className="level-bar" data-tier={tierOf(level)} aria-hidden="true">
                  <motion.span
                    initial={false}
                    animate={{ scaleX: level / MAX_LEVEL }}
                    transition={SPRING}
                  />
                  {TICKS.map((tick) => (
                    <i key={tick} style={{ left: `${tick}%` }} />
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

      <Barracks userId={userId} view={view} stock={stock} now={now} onTrain={train} />
    </>
  )
}

/**
 * Relit la vue lorsqu'une armée atteint sa cible ou rentre : la consultation distribue
 * la boîte d'envoi, qui livre la bataille ou le retour.
 */
function useCampaignRefresh(
  view: VillageView | null | undefined,
  now: number,
  refresh: () => void,
) {
  const campaigns = view?.campaigns ?? []
  const due =
    campaigns.filter((c) => now >= c.arrivesAt).length +
    campaigns.filter((c) => now >= c.returnsAt).length
  // Une relecture par échéance atteinte, et une seconde quelques secondes plus tard, qui
  // couvre une distribution encore en cours.
  useEffect(() => {
    if (due === 0) return
    refresh()
    const timer = setTimeout(refresh, 3_000)
    return () => clearTimeout(timer)
  }, [due, refresh])
}

/** Caserne : armée du village, file d'entraînement et recrutement. */
function Barracks({
  userId,
  view,
  stock,
  now,
  onTrain,
}: {
  userId: string
  view: VillageView
  stock: Stock
  now: number
  onTrain: (unit: Unit, count: number) => void
}) {
  const army = armyAt(view, now)
  const queue = view.training.filter((batch) => batch.readyAt > now)
  const barracks = view.levels.barracks
  const [counts, setCounts] = useState<Record<Unit, number>>(() => ({
    ...unitsOf(5),
    knight: 2,
    champion: 2,
    warlord: 1,
  }))
  // Objets forgés de l'atelier : ils équipent les unités d'élite.
  const { inventory } = useInventory(userId)

  return (
    <section className="panel" aria-label="Caserne">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2>
          <Entity kind="barracks" /> Caserne
        </h2>
        <span className="row">
          {UNITS.filter((unit) => army[unit] > 0).map((unit) => (
            <span key={unit} className="cost">
              <Entity kind={unit} /> <AnimatedNumber value={army[unit]} />
            </span>
          ))}
          <Link href="/war" className="badge">
            Partir en guerre →
          </Link>
        </span>
      </div>
      {barracks === 0 && <p className="muted">Construisez la caserne pour entraîner une armée.</p>}
      <motion.div className="units" variants={stagger} initial="hidden" animate="show">
        {UNITS.map((unit) => {
          const spec = UNIT_CATALOG[unit]
          const locked = barracks < spec.barracks
          const count = counts[unit]
          const cost = trainingCost(unit, count)
          const item = spec.equipment
          const owned = item ? (inventory[item] ?? 0) : 0
          const lacksItems = item !== null && owned < count
          return (
            <motion.article
              key={unit}
              className="unit"
              data-locked={locked}
              data-elite={item !== null}
              variants={rise}
            >
              <header>
                <span className="b-icon" aria-hidden="true">
                  {look(unit).glyph}
                </span>
                <span>
                  <span className="b-name">{look(unit).label}</span>
                  <p className="b-desc">{UNIT_DESCRIPTIONS[unit]}</p>
                </span>
              </header>
              {item && (
                <p className="equipment">
                  <Entity kind={item} /> Équipé à la forge : 1 {look(item).label.toLowerCase()} par
                  unité · <b>{owned}</b> en stock
                </p>
              )}
              <dl className="stats">
                <div>
                  <dt>Attaque</dt>
                  <dd>{spec.attack}</dd>
                </div>
                <div>
                  <dt>Défense</dt>
                  <dd>{spec.defense}</dd>
                </div>
                <div>
                  <dt>Charge</dt>
                  <dd>{spec.carry}</dd>
                </div>
                <div>
                  <dt>Durée</dt>
                  <dd>{duration(view.trainingMs[unit])}</dd>
                </div>
              </dl>
              {locked ? (
                <span className="badge" data-tone="hard">
                  Caserne niveau {spec.barracks} requise
                </span>
              ) : (
                <>
                  <div className="costs">
                    {Object.entries(cost).map(([r, n]) => (
                      <span
                        key={r}
                        className="cost"
                        data-missing={stock[r as keyof Stock] < (n ?? 0)}
                      >
                        <Entity kind={r} /> {n}
                      </span>
                    ))}
                    {item && (
                      <span className="cost" data-missing={lacksItems}>
                        <Entity kind={item} /> {count}
                      </span>
                    )}
                  </div>
                  <div className="row">
                    <input
                      className="amount"
                      type="number"
                      min={1}
                      max={MAX_BATCH}
                      aria-label={`Nombre d'unités : ${look(unit).label}`}
                      value={count}
                      onChange={(e) =>
                        setCounts({
                          ...counts,
                          [unit]: Math.max(1, Math.min(MAX_BATCH, Number(e.target.value) || 1)),
                        })
                      }
                    />
                    <motion.button
                      type="button"
                      disabled={!canAfford(stock, cost) || lacksItems}
                      whileTap={{ scale: 0.94 }}
                      onClick={() => onTrain(unit, count)}
                    >
                      Entraîner
                    </motion.button>
                  </div>
                </>
              )}
            </motion.article>
          )
        })}
      </motion.div>
      {view.refusals.map((refusal) => (
        <p key={refusal.at} className="error" role="status">
          {refusal.count} × {look(refusal.unit).label} refusé{refusal.count > 1 ? 's' : ''} : il
          manquait {refusal.missing} {look(refusal.equipment).label.toLowerCase()}
          {refusal.missing > 1 ? 's' : ''} à la forge. Les ressources ont été rendues.
        </p>
      ))}
      {(queue.length > 0 || view.equipping.length > 0) && (
        <ul className="offers queue">
          {view.equipping.map((order) => (
            <li key={order.batchId}>
              <span>
                <Entity kind={order.unit} /> {order.count} × {look(order.unit).label}
              </span>
              <span className="muted">
                <Entity kind={order.equipment} /> Équipement en cours à la forge…
              </span>
            </li>
          ))}
          <AnimatePresence initial={false}>
            {queue.map((batch) => (
              <motion.li
                key={`${batch.unit}-${batch.readyAt}`}
                layout
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 12 }}
                transition={SPRING}
              >
                <span>
                  <Entity kind={batch.unit} /> {batch.count} × {look(batch.unit).label}
                </span>
                <span className="muted">Prêts dans {duration(batch.readyAt - now)}</span>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Guerre
// ---------------------------------------------------------------------------

/** Armée vide, point de départ du formulaire d'attaque. */
const NO_UNITS: Army = unitsOf(0)

/** Position d'une armée en marche sur la carte, entre son village et sa cible. */
function marchOf(campaign: Campaign, from: { x: number; y: number }, now: number) {
  const to = coordinatesOf(campaign.targetId)
  const outbound = now < campaign.arrivesAt
  const t = outbound
    ? (now - campaign.at) / (campaign.arrivesAt - campaign.at)
    : (now - campaign.arrivesAt) / (campaign.returnsAt - campaign.arrivesAt)
  const p = Math.max(0, Math.min(1, t))
  const [a, b] = outbound ? [from, to] : [to, from]
  return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, outbound, progress: p }
}

/** Écran de la Guerre : carte de tous les villages, attaques en cours et rapports. */
export function WarScreen({ userId }: { userId: string }) {
  const [view, setView] = useState<VillageView | null | undefined>(undefined)
  const [now, setNow] = useState(() => Date.now())
  const [error, setError] = useState<string | null>(null)
  const [target, setTarget] = useState<string | null>(null)
  const [units, setUnits] = useState<Army>(NO_UNITS)
  const { map, refresh: refreshMap } = useWorldMap()

  const refresh = useCallback(async () => {
    const res = await client.village.$get()
    if (res.ok) setView((await res.json()).view)
  }, [])
  useEffect(() => {
    refresh()
  }, [refresh])
  const status = useChannel(villageChannel(userId), refresh)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [])
  useCampaignRefresh(view, now, refresh)

  const villages = map?.villages ?? []
  const others = villages.filter((village) => !village.me)
  const selected = others.find((village) => village.playerId === target) ?? null
  const online = others.filter((village) => village.online).length

  async function launch() {
    if (!selected) return
    const res = await client.village.raids.$post({
      json: { targetId: selected.playerId, units },
    })
    const body = (await res.json()) as { view: VillageView } | { error: ApiError }
    if ('error' in body) {
      setError(ERRORS[body.error.code])
      return
    }
    setError(null)
    setView(body.view)
    setUnits(NO_UNITS)
    refreshMap()
  }

  const title = (
    <div className="screen-head">
      <div>
        <span className="eyebrow">Campagnes militaires</span>
        <h1>
          <Entity kind="war" /> Guerre
        </h1>
      </div>
      <span className="row">
        <span className="badge">
          {others.length} {others.length > 1 ? 'villages rivaux' : 'village rival'}
        </span>
        <span className="badge" data-tone={online > 0 ? 'ok' : undefined}>
          {online} connecté{online > 1 ? 's' : ''}
        </span>
        <span className="status" data-status={status}>
          {STATUS_LABELS[status]}
        </span>
      </span>
    </div>
  )

  if (view === undefined) return title
  if (view === null) {
    return (
      <>
        {title}
        <p className="panel">
          Fondez d'abord votre <Link href="/village">village</Link> pour lever une armée.
        </p>
      </>
    )
  }

  const army = armyAt(view, now)
  const sent = headcount(units)
  const travel = selected && sent > 0 ? travelMs(units, userId, selected.playerId) : null

  return (
    <>
      {title}
      <div className="war">
        <WarMap
          villages={villages}
          campaigns={view.campaigns}
          me={userId}
          now={now}
          selected={target}
          onSelect={(id) => {
            setTarget(id)
            setError(null)
          }}
        />

        <motion.aside
          className="panel war-side"
          initial={{ opacity: 0, x: 16 }}
          animate={{ opacity: 1, x: 0 }}
          transition={SPRING}
        >
          <AnimatePresence mode="wait">
            {selected ? (
              <motion.div
                key={selected.playerId}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
              >
                <span className="eyebrow">Cible</span>
                <h2>
                  <Entity kind="village" /> {selected.name}
                </h2>
                <p className="muted">
                  {selected.online ? 'Seigneur connecté' : 'Seigneur absent'} · {selected.levels}{' '}
                  niveaux de bâtiments ·{' '}
                  {Math.round(
                    Math.hypot(
                      selected.x - coordinatesOf(userId).x,
                      selected.y - coordinatesOf(userId).y,
                    ),
                  )}{' '}
                  lieues
                </p>
                <div className="dispatch">
                  {UNITS.filter((unit) => army[unit] > 0).map((unit) => (
                    <label key={unit} className="dispatch-row">
                      <span>
                        <Entity kind={unit} /> {look(unit).label}
                        <span className="muted"> ({army[unit]})</span>
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={army[unit]}
                        value={Math.min(units[unit], army[unit])}
                        disabled={army[unit] === 0}
                        onChange={(e) => setUnits({ ...units, [unit]: Number(e.target.value) })}
                      />
                      <b>{Math.min(units[unit], army[unit])}</b>
                    </label>
                  ))}
                  <button type="button" className="ghost" onClick={() => setUnits(army)}>
                    Toute l'armée
                  </button>
                </div>
                <dl className="stats">
                  <div>
                    <dt>Attaque</dt>
                    <dd>{attackOf(units)}</dd>
                  </div>
                  <div>
                    <dt>Charge</dt>
                    <dd>{carryOf(units)}</dd>
                  </div>
                  <div>
                    <dt>Trajet</dt>
                    <dd>{travel === null ? '—' : duration(travel)}</dd>
                  </div>
                </dl>
                <motion.button
                  type="button"
                  className="attack"
                  disabled={sent === 0}
                  whileHover={sent > 0 ? { y: -2 } : undefined}
                  whileTap={sent > 0 ? { scale: 0.95 } : undefined}
                  onClick={launch}
                >
                  ⚔️ Lancer l'attaque
                </motion.button>
                <AnimatePresence>
                  {error && (
                    <motion.p
                      className="error"
                      role="status"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                    >
                      {error}
                    </motion.p>
                  )}
                </AnimatePresence>
              </motion.div>
            ) : (
              <motion.div key="none" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <span className="eyebrow">Votre armée</span>
                <div className="costs" style={{ margin: '10px 0 14px' }}>
                  {UNITS.filter((unit) => army[unit] > 0).map((unit) => (
                    <span key={unit} className="cost">
                      <Entity kind={unit} /> {army[unit]}
                    </span>
                  ))}
                </div>
                <p className="muted">
                  {others.length === 0
                    ? 'Aucun autre village dans le royaume pour le moment. La carte se met à jour toute seule.'
                    : 'Choisissez un village sur la carte pour préparer une attaque.'}
                </p>
                {headcount(army) === 0 && (
                  <p className="muted">
                    Entraînez des unités à la <Link href="/village">caserne</Link> de votre village.
                  </p>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.aside>
      </div>

      <section className="panel" aria-label="Armées en marche">
        <h2>Armées en marche</h2>
        {view.campaigns.length === 0 && <p className="muted">Aucune armée en campagne.</p>}
        <ul className="offers">
          <AnimatePresence initial={false}>
            {view.campaigns.map((campaign) => {
              const march = marchOf(campaign, coordinatesOf(userId), now)
              const left = (march.outbound ? campaign.arrivesAt : campaign.returnsAt) - now
              return (
                <motion.li
                  key={campaign.raidId}
                  className="job"
                  layout
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 12 }}
                  transition={SPRING}
                >
                  <span>
                    {march.outbound ? '→' : '←'} <b>{campaign.targetName}</b>{' '}
                    {UNITS.filter((u) => (campaign.units[u] ?? 0) > 0).map((u) => (
                      <span key={u} className="cost">
                        <Entity kind={u} /> {campaign.units[u]}
                      </span>
                    ))}
                  </span>
                  <span className="muted">
                    {left > 0
                      ? `${march.outbound ? 'Arrivée' : 'Retour'} dans ${duration(left)}`
                      : march.outbound
                        ? 'Bataille en cours...'
                        : 'Retour imminent...'}
                  </span>
                  <span className="progress" data-status={march.outbound ? 'forging' : 'paying'}>
                    <motion.span
                      animate={{ scaleX: march.progress }}
                      transition={{ duration: 0.25, ease: 'linear' }}
                    />
                  </span>
                </motion.li>
              )
            })}
          </AnimatePresence>
        </ul>
      </section>

      <section className="panel" aria-label="Rapports de bataille">
        <h2>Rapports de bataille</h2>
        {view.reports.length === 0 && <p className="muted">Aucune bataille pour le moment.</p>}
        <ul className="reports">
          <AnimatePresence initial={false}>
            {view.reports.map((report) => (
              <Report key={`${report.raidId}-${report.role}`} report={report} />
            ))}
          </AnimatePresence>
        </ul>
      </section>
    </>
  )
}

/** Rapport d'une bataille, à l'attaque ou en défense. */
function Report({ report }: { report: RaidReport }) {
  const won = report.outcome === 'victory'
  const title =
    report.role === 'attack'
      ? `${won ? 'Victoire' : 'Défaite'} contre ${report.opponentName}`
      : `${won ? 'Attaque repoussée' : 'Village pillé'} par ${report.opponentName}`
  const lost = UNITS.filter((u) => report.losses[u] > 0)
  const killed = UNITS.filter((u) => report.enemyLosses[u] > 0)
  const loot = Object.entries(report.loot).filter(([, n]) => (n ?? 0) > 0)
  return (
    <motion.li
      className="report"
      data-won={won}
      layout
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={SPRING}
    >
      <span className="report-icon" aria-hidden="true">
        {report.role === 'attack' ? (won ? '🏆' : '💀') : won ? '🛡️' : '🔥'}
      </span>
      <div>
        <strong>{title}</strong>
        <span className="muted">
          {' '}
          ·{' '}
          {new Date(report.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
        </span>
        <div className="costs">
          {lost.length > 0 && <span className="muted">Pertes :</span>}
          {lost.map((u) => (
            <span key={u} className="cost" data-missing="true">
              <Entity kind={u} /> −{report.losses[u]}
            </span>
          ))}
          {killed.length > 0 && <span className="muted">Ennemis abattus :</span>}
          {killed.map((u) => (
            <span key={u} className="cost">
              <Entity kind={u} /> {report.enemyLosses[u]}
            </span>
          ))}
          {loot.length > 0 && (
            <span className="muted">{report.role === 'attack' ? 'Butin :' : 'Pillé :'}</span>
          )}
          {loot.map(([r, n]) => (
            <span key={r} className="cost" data-missing={report.role === 'defense'}>
              <Entity kind={r} /> {report.role === 'attack' ? '+' : '−'}
              {n}
            </span>
          ))}
        </div>
      </div>
    </motion.li>
  )
}

/**
 * Mini-carte du royaume : le village du joueur, ceux des autres joueurs, et les armées
 * en marche. Un village se choisit d'un clic, ou au clavier.
 */
function WarMap({
  villages,
  campaigns,
  me,
  now,
  selected,
  onSelect,
}: {
  villages: MapVillage[]
  campaigns: Campaign[]
  me: string
  now: number
  selected: string | null
  onSelect: (id: string) => void
}) {
  const home = coordinatesOf(me)
  const target = villages.find((v) => v.playerId === selected)
  // Relief décoratif, toujours au même endroit : collines et bosquets.
  const scenery = useMemo(() => {
    let seed = 7
    const random = () => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    return Array.from({ length: 46 }, (_, i) => ({
      key: i,
      x: 1 + random() * (MAP_SIZE - 2),
      y: 1 + random() * (MAP_SIZE - 2),
      kind: random() > 0.55 ? 'hill' : 'tree',
      size: 0.6 + random() * 0.8,
    }))
  }, [])

  return (
    <div className="war-map">
      {/* biome-ignore lint/a11y/useSemanticElements: un dessin SVG ne peut pas être un fieldset ; le groupe rassemble les villages à choisir. */}
      <svg
        viewBox={`-1 -1 ${MAP_SIZE + 2} ${MAP_SIZE + 2}`}
        role="group"
        aria-label="Carte du royaume"
      >
        <defs>
          <radialGradient id="parchment" cx="50%" cy="45%" r="75%">
            <stop offset="0%" stopColor="#f6e7c4" />
            <stop offset="70%" stopColor="#e7cf9c" />
            <stop offset="100%" stopColor="#c9a76a" />
          </radialGradient>
          <pattern id="grid" width="4" height="4" patternUnits="userSpaceOnUse">
            <path d="M 4 0 L 0 0 0 4" fill="none" stroke="#a0804a" strokeWidth="0.04" />
          </pattern>
        </defs>
        <rect
          x="-1"
          y="-1"
          width={MAP_SIZE + 2}
          height={MAP_SIZE + 2}
          rx="1.5"
          fill="url(#parchment)"
        />
        <rect x="0" y="0" width={MAP_SIZE} height={MAP_SIZE} fill="url(#grid)" opacity="0.7" />
        <path
          d={`M -1 ${MAP_SIZE * 0.62} C ${MAP_SIZE * 0.25} ${MAP_SIZE * 0.5}, ${MAP_SIZE * 0.45} ${MAP_SIZE * 0.8}, ${MAP_SIZE + 1} ${MAP_SIZE * 0.7}`}
          fill="none"
          stroke="#7fb4d8"
          strokeWidth="0.9"
          strokeLinecap="round"
          opacity="0.75"
        />
        {scenery.map((item) =>
          item.kind === 'hill' ? (
            <path
              key={item.key}
              d={`M ${item.x - item.size} ${item.y + 0.4} L ${item.x} ${item.y - item.size * 0.9} L ${item.x + item.size} ${item.y + 0.4} Z`}
              fill="#c2a06a"
              stroke="#8f7040"
              strokeWidth="0.06"
            />
          ) : (
            <circle
              key={item.key}
              cx={item.x}
              cy={item.y}
              r={item.size * 0.45}
              fill="#7d9f5a"
              opacity="0.8"
            />
          ),
        )}
        <g fontSize="1.4" fill="#6a4f2a" opacity="0.7" textAnchor="middle">
          <text x={MAP_SIZE - 2.2} y="2.8">
            N
          </text>
          <path d={`M ${MAP_SIZE - 2.2} 3.2 l -0.6 1.6 l 0.6 -0.4 l 0.6 0.4 Z`} fill="#6a4f2a" />
        </g>

        {target && (
          <motion.line
            x1={home.x}
            y1={home.y}
            x2={target.x}
            y2={target.y}
            stroke="#b3261e"
            strokeWidth="0.18"
            strokeDasharray="0.6 0.4"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1, strokeDashoffset: [0, -2] }}
            transition={{ strokeDashoffset: { repeat: Infinity, duration: 1, ease: 'linear' } }}
          />
        )}

        {campaigns.map((campaign) => {
          const to = coordinatesOf(campaign.targetId)
          const march = marchOf(campaign, home, now)
          return (
            <g key={campaign.raidId}>
              <line
                x1={home.x}
                y1={home.y}
                x2={to.x}
                y2={to.y}
                stroke="#5b3a1a"
                strokeWidth="0.1"
                strokeDasharray="0.3 0.3"
                opacity="0.6"
              />
              <g transform={`translate(${march.x} ${march.y})`}>
                <circle
                  r="0.75"
                  fill={march.outbound ? '#b3261e' : '#2f7d4a'}
                  stroke="#fff"
                  strokeWidth="0.12"
                />
                <text fontSize="0.9" textAnchor="middle" dominantBaseline="central">
                  {march.outbound ? '⚔' : '💰'}
                </text>
              </g>
            </g>
          )
        })}

        {villages.map((village) => {
          const isSelected = village.playerId === selected
          return (
            // biome-ignore lint/a11y/useSemanticElements: un élément SVG ne peut pas être un bouton HTML.
            <g
              key={village.playerId}
              transform={`translate(${village.x} ${village.y})`}
              className="map-village"
              data-me={village.me}
              data-online={village.online}
              data-selected={isSelected}
              role="button"
              tabIndex={village.me ? -1 : 0}
              aria-label={
                village.me
                  ? `Votre village : ${village.name}`
                  : `Attaquer ${village.name}${village.online ? ' (connecté)' : ' (absent)'}`
              }
              aria-pressed={village.me ? undefined : isSelected}
              onClick={() => !village.me && onSelect(village.playerId)}
              onKeyDown={(e) => {
                if (!village.me && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault()
                  onSelect(village.playerId)
                }
              }}
            >
              {village.online && !village.me && (
                <motion.circle
                  r="1.4"
                  fill="none"
                  stroke="#3fae5a"
                  strokeWidth="0.15"
                  animate={{ r: [1.2, 2.2], opacity: [0.8, 0] }}
                  transition={{ repeat: Infinity, duration: 1.8, ease: 'easeOut' }}
                />
              )}
              <circle
                r={isSelected ? 1.5 : 1.15}
                fill={village.me ? '#3d7cf0' : isSelected ? '#b3261e' : '#f6efe0'}
                stroke="#3a2614"
                strokeWidth="0.14"
              />
              <text fontSize="1.3" textAnchor="middle" dominantBaseline="central">
                🏰
              </text>
              <text className="map-name" y="2.6" fontSize="1" textAnchor="middle">
                {village.me ? 'Vous' : village.name}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
