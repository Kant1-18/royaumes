'use client'
import { hc } from 'hono/client'
import Link from 'next/link'
import {
  type CSSProperties,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { LordDiplomacy } from '@/modules/diplomacy/ui'
import { useInventory } from '@/modules/forge/ui'
import { gameOf } from '@/modules/games/contracts'
import type { MapColony, MapVillage } from '@/modules/map/contracts'
import { useWorldMap } from '@/modules/map/ui'
import { type TileDetail, titleOf } from '@/modules/territory/contracts'
import {
  recallGarrison,
  recallMarch,
  takeTerritoryDecision,
  tileDetail,
  unifyTerritory,
  useDecisions,
  useTerritory,
  useUnification,
} from '@/modules/territory/ui'
import { type ChannelStatus, useChannel } from '@/platform/realtime/use-channel'
import { Affordability, Cost, compact } from '@/ui/cost'
import { Entity } from '@/ui/entity'
import { Icon } from '@/ui/icons'
import { AnimatedNumber, AnimatePresence, motion, Reveal, rise, SPRING, stagger } from '@/ui/motion'
import { ResourcesContext, useNow } from '@/ui/resources'
import { type TabItem, Tabs, useHashTab } from '@/ui/tabs'
import { look } from '@/ui/theme'
import { useWorldCovered } from '@/ui/world'
import type { RealmApi } from './api'
import { CapitalMap, placementLabel } from './capital-map'
import { CivTerritory, EraPanel, SiteWorks, TileWorks } from './civ-ui'
import {
  type Army,
  armyAt,
  attackOf,
  BANNER_COLORS,
  type BarracksRecord,
  BOROUGH_GROUNDS,
  BUILD_RADIUS,
  BUILDING_ERA,
  BUILDINGS,
  type Building,
  type Campaign,
  COLONY_BUILDINGS,
  COLONY_RANGE,
  COLONY_RANK,
  CORE_RADIUS,
  type ColonyBuilding,
  type ColonyView,
  canEnter,
  carryOf,
  civRank,
  coordinatesOf,
  DECISION_COOLDOWN_MS,
  type DomainError,
  defenseOf,
  EMBLEMS,
  ERA_NAMES,
  ERAS,
  EXPEDITION_RANGE,
  eraMight,
  expeditionOrigin,
  FEAST_BONUS,
  FEAST_MS,
  goldToHasten,
  type Hex,
  headcount,
  hexDistance,
  hexOf,
  IMPROVEMENTS,
  INSTANT_PRICE_GROWTH,
  isAfloat,
  isClaimable,
  isValidPath,
  LEVY_SOLDIERS_PER_LAND,
  LIFESTYLE_TEXTS,
  MAX_BATCH,
  MAX_LEVEL,
  MAX_MARCH,
  MAX_RAID_MARCH,
  MOTTO_MAX,
  marchStepMs,
  PLACED_BUILDINGS,
  placementCandidates,
  type RaidReport,
  RESOURCES,
  SAPPERS_REQUIRED,
  SETTLE_CLEARANCE,
  type Settlement,
  SPECIAL_TEXTS,
  type Stock,
  shortestPath,
  stockAt,
  TAX_GOLD_PER_LAND,
  terrainOf,
  tileIdOf,
  topUpWithGold,
  trainingCost,
  UNIFIED_REACH,
  UNIT_CATALOG,
  UNIT_ERA,
  UNIT_SPECIALS,
  UNITS,
  type Unit,
  unitNameAt,
  VILLAGE_CONQUEST_FORTIFICATION,
  type VillageDecisionView,
  type VillageStyle,
  type VillageView,
  villageChannel,
  WARLORD_AURA,
  WARLORD_MAX,
  WONDER_BUILDINGS,
  WONDER_ERA,
  yieldOf,
} from './contracts'
import { CourtPanel, GovernorPanel } from './court-ui'
import { HexMap, TERRAIN_ICONS, TERRAIN_LABELS } from './hex-map'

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
  BATCH_NOT_FOUND: 'Ce lot est déjà prêt.',
  EMPTY_ARMY: 'Choisissez au moins une unité à envoyer.',
  NOT_ENOUGH_UNITS: "Vous n'avez pas assez d'unités.",
  CANNOT_ATTACK_SELF: 'Vous ne pouvez pas attaquer votre propre village.',
  TARGET_NOT_FOUND: "Ce village n'existe plus.",
  INVALID_STYLE: 'Apparence invalide.',
  TILE_NOT_CLAIMABLE: 'Cette case ne peut pas être occupée.',
  TILE_OUT_OF_RANGE: 'Cette case est trop loin de votre village et de vos colonies.',
  INVALID_PATH:
    'Chemin impossible : il part d’une case voisine de votre village, d’une colonie ou d’une terre unifiée, avance de case en case, évite l’eau (sans flotte) et la montagne (sans sapeurs), et compte au plus deux fois la portée de son départ hors de vos terres.',
  SAPPERS_REQUIRED: 'Il faut au moins 2 sapeurs pour franchir ou occuper la montagne.',
  TILE_NOT_HELD: 'Une colonie se fonde sur une case que vous tenez.',
  TILE_ALREADY_SETTLED: 'Une colonie occupe déjà cette case.',
  COLONY_NOT_FOUND: "Cette colonie n'existe pas.",
  COLONY_LEVEL_CAP: 'Améliorez d’abord ce bâtiment au village principal.',
  NOT_PLACED: 'Rejoignez d’abord la partie en cours depuis la carte.',
  ALREADY_PLACED: 'Votre village est déjà sur la carte.',
  SETTLER_REQUIRED: 'Il faut un colon, entraîné à la caserne, pour fonder une colonie lointaine.',
  SETTLER_RESERVED: 'Le colon ne part que pour fonder une colonie.',
  PLACEMENT_REQUIRED: 'Choisissez la case où bâtir ce bâtiment.',
  PLACEMENT_INVALID: 'Ce bâtiment ne peut pas être bâti sur cette case.',
  HARBOR_REQUIRED: 'Améliorez d’abord votre port pour construire ce navire.',
  DECISION_LOCKED: 'Unifiez d’abord le territoire de votre village.',
  DECISION_COOLDOWN: 'Cette décision a déjà été prise récemment.',
  TITLE_REQUIRED:
    'Il faut un titre plus élevé (les colonies s’ouvrent au titre de vicomte, les décisions selon leur rang).',
  ERA_REQUIRED: 'Il faut atteindre une ère plus avancée.',
  ERA_CAP: 'Ce bâtiment a atteint le plafond de votre ère : passez à l’ère suivante.',
  LAST_ERA: 'Vous êtes à la dernière ère.',
  SCIENCE_REQUIRED: 'Il vous manque du Savoir pour passer à l’ère suivante.',
  IMPROVEMENT_NOT_FOUND: 'Aucun aménagement sur cette case.',
  USE_IMPROVEMENTS: 'Ce bâtiment se bâtit en aménagements, case par case, sur votre territoire.',
  NOT_AN_IMPROVEMENT: 'Ce bâtiment n’est pas un aménagement.',
  CIV_ONLY: 'Réservé aux parties aux règles des ères.',
  RESOURCE_REQUIRED:
    'Cette unité demande une ressource stratégique : bâtissez un aménagement sur une case qui la porte.',
  TREATY:
    'Un traité ou une trêve vous lie à ce seigneur : rompez le traité d’abord, au risque du parjure, ou attendez la fin de la trêve.',
  WAR_REQUIRED:
    'Prendre une ville demande une guerre déclarée contre son seigneur (onglet Diplomatie).',
  DECISION_DONE: 'Cette décision a déjà été prise.',
  VICTORY_INACTIVE: 'Cette victoire ne compte pas dans la partie.',
  NOT_ENOUGH_PRESTIGE: 'Votre prestige ne suffit pas.',
  NOT_ENOUGH_PIETY: 'Votre piété ne suffit pas.',
  GOVERNOR_NOT_FOUND: 'Ce bourg n’a pas de gouverneur.',
  IN_REVOLT: 'Ce bourg est en sécession : matez d’abord la révolte.',
  NO_REVOLT: 'Ce bourg n’est pas en révolte.',
  CARD_NOT_FOUND: 'Cet événement est déjà passé.',
  INVALID_CHOICE: 'Choix impossible.',
  WONDER_BUILT: 'Votre Merveille est déjà achevée.',
  WONDER_LOCKED: 'La Merveille demande une capitale plus développée.',
  FLEET_REQUIRED:
    'La mer ne se franchit qu’en flotte : il faut des navires qui portent toutes vos troupes (20 par transport, 5 par navire de guerre).',
}

/** Indique si le stock couvre un coût ; faux si le coût est absent (niveau maximal). */
/** Or d'un achat immédiat : celui du temps épargné, majoré par les achats en or passés. */
function goldWithFactor(ms: number, factor: number) {
  const base = goldToHasten(ms)
  return base === 0 ? 0 : Math.ceil(base * factor)
}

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
  harbor: 'Pêche, et construit les navires (sur la côte)',
  library: 'Produit du Savoir, qui fait passer les ères',
  chapel: 'Produit de la piété',
}

/** Rôle de chaque unité, rappelé sur sa fiche. */
const UNIT_DESCRIPTIONS: Record<Unit, string> = {
  soldier: 'Robuste en défense, bon marché',
  spearman: 'Mur de piques : la défense la moins chère',
  archer: "Puissant à l'attaque, fragile",
  berserker: 'Frappe très fort, ne pare rien',
  knight: 'Rapide, fort et grand pilleur',
  guardian: 'Inébranlable derrière son bouclier',
  sapper: 'Dix sapeurs abattent un niveau du rempart adverse, jusqu’à la moitié',
  champion: "L'élite de l'armée, en attaque comme en défense",
  warlord: `+${Math.round(WARLORD_AURA * 100)} % à son armée (${WARLORD_MAX} au plus)`,
  settler: 'Fonde une colonie loin de vos terres, à l’écart des autres seigneurs',
  transport: 'Porte 20 unités sur l’eau ; fragile au combat',
  warship: 'Livre les batailles navales et tient la mer ; porte 5 unités',
}

/** Quantité nulle de chaque sorte d'unités. */
const unitsOf = (n: number) => Object.fromEntries(UNITS.map((unit) => [unit, n])) as Army

/** Village vierge, montré avant la fondation. */
const _EMPTY_LEVELS = Object.fromEntries(BUILDINGS.map((b) => [b, 0])) as Record<Building, number>

/** Durée lisible : « 2 h 05 min 30 s », « 1 min 05 s », ou « 12 s ». */
function duration(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const pad = (n: number) => String(n).padStart(2, '0')
  if (hours > 0) return `${hours} h ${pad(minutes)} min ${pad(seconds % 60)} s`
  return minutes > 0 ? `${minutes} min ${pad(seconds % 60)} s` : `${seconds % 60} s`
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
// ---------------------------------------------------------------------------
// Village partagé par toutes les pages du jeu
// ---------------------------------------------------------------------------

interface VillageState {
  /** undefined : chargement en cours ; null : aucun village fondé. */
  view: VillageView | null | undefined
  setView: (view: VillageView) => void
  refresh: () => Promise<void>
  status: ChannelStatus
}

const VillageContext = createContext<VillageState | null>(null)

/** Village du joueur, lu et suivi en temps réel une seule fois pour toutes les pages. */
function useVillage(): VillageState {
  const village = useContext(VillageContext)
  if (!village) throw new Error('VillageProvider manquant')
  return village
}

/**
 * Fournit le village du joueur aux pages du jeu, et ses ressources aux autres modules :
 * une seule lecture, un seul abonnement temps réel, quelle que soit la page.
 */
export function VillageProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [view, setView] = useState<VillageView | null | undefined>(undefined)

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
  // Une rafale d'événements (une unification annonce des dizaines de cases) ne provoque
  // qu'une relecture, après un court instant de calme.
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => clearTimeout(pending.current ?? undefined), [])
  const status = useChannel(villageChannel(userId), () => {
    clearTimeout(pending.current ?? undefined)
    pending.current = setTimeout(refresh, 250)
  })
  useCampaignRefresh(view, useNow(1_000), refresh)

  const village = useMemo(() => ({ view, setView, refresh, status }), [view, refresh, status])
  const resources = useMemo(
    () => ({
      stockAt: (now: number) => (view ? stockAt(view, now) : null),
      rates: view?.ratesPerMinute,
      refresh: () => void refresh(),
    }),
    [view, refresh],
  )
  return (
    <VillageContext.Provider value={village}>
      <ResourcesContext.Provider value={resources}>{children}</ResourcesContext.Provider>
    </VillageContext.Provider>
  )
}

/**
 * Bandeau des ressources, collé en haut de l'écran sur toutes les pages du jeu : le stock,
 * extrapolé en continu, et la production de chaque ressource.
 */
export function ResourceBar() {
  const { view } = useVillage()
  const now = useNow(500)
  if (!view) return null
  const stock = stockAt(view, now)
  return (
    <section className="resource-bar" aria-label="Ressources">
      {RESOURCES.map((r) => (
        <span
          key={r}
          className="resource-chip"
          style={{ '--tone': `var(--${r})` } as CSSProperties}
          title={`${look(r).label} : ${Math.floor(stock[r]).toLocaleString('fr-FR')} (+${view.ratesPerMinute[r]} / min)`}
        >
          <Icon name={look(r).icon} />
          <span className="sr-only">{look(r).label} : </span>
          <span className="resource-amount">{compact(stock[r])}</span>
          <span className="resource-rate">+{compact(view.ratesPerMinute[r])}/min</span>
        </span>
      ))}
      {view.feudal && (
        <Link
          href="/court"
          className="resource-chip feudal-chip"
          title="Prestige et piété : la Cour"
        >
          <Icon name="laurel" />
          <span className="sr-only">Prestige : </span>
          <span className="resource-amount">{compact(view.feudal.prestige)}</span>
          <Icon name="cross" />
          <span className="sr-only">Piété : </span>
          <span className="resource-amount">{compact(view.feudal.piety)}</span>
        </Link>
      )}
    </section>
  )
}

/** Sections de la page du village, chacune dans son onglet. */
const VILLAGE_TABS = ['batiments', 'caserne', 'colonies', 'blason'] as const
type VillageTab = (typeof VILLAGE_TABS)[number]

export function VillageScreen({ userId }: { userId: string }) {
  const { view, setView, status } = useVillage()
  // Le stock est extrapolé localement deux fois par seconde, sans interroger le serveur.
  const now = useNow(500)
  const [error, setError] = useState<string | null>(null)
  // Bâtiment mis en avant, sur la carte de la capitale comme dans la liste.
  const [selected, setSelected] = useState<Building | null>(null)
  // Bâtiment dont on choisit la case, à sa construction.
  const [placing, setPlacing] = useState<Building | null>(null)
  // Apparence en cours de choix : la scène la montre avant qu'elle soit enregistrée.
  const [draft, setDraft] = useState<VillageStyle | null>(null)
  const [styleError, setStyleError] = useState<string | null>(null)
  const cards = useRef<Partial<Record<Building, HTMLElement | null>>>({})
  const [tab, setTab] = useHashTab(VILLAGE_TABS, 'batiments')

  // COMMANDES : chaque réponse contient la vue à jour, ou une erreur.
  async function found(name: string) {
    const res = await client.village.$post({ json: { name } })
    handle(await res.json())
  }
  async function upgrade(building: Building) {
    // Un bâtiment à poser sur la carte demande d'abord sa case.
    if (
      view?.placesBuildings &&
      PLACED_BUILDINGS.includes(building) &&
      !view.placements[building]
    ) {
      // Règles des ères : le bâtiment se pose de lui-même sur la meilleure case libre.
      if (view.civ && view.home) {
        const taken = [
          ...(Object.values(view.placements) as string[]),
          ...view.civ.improvements.map((i) => i.tileId),
          ...view.colonies.map((colony) => colony.tileId),
        ]
        const best = placementCandidates(building, view.home, view.seed, taken).find((c) =>
          view.civ?.territory.includes(c.tileId),
        )
        if (best) return build(building, best.tileId)
        setError('Aucune case libre de votre territoire pour ce bâtiment.')
        return
      }
      setPlacing(building)
      setError(null)
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    const res = await client.village.upgrade.$post({ json: { building } })
    handle(await res.json())
  }
  /** Construit un bâtiment sur la case choisie. */
  async function build(building: Building, tileId: string) {
    const res = await client.village.upgrade.$post({ json: { building, tileId } })
    setPlacing(null)
    handle(await res.json())
  }
  async function buildWonder() {
    if (!window.confirm('Achever la Merveille ? Son coût est immense, et sans retour.')) return
    const res = await client.village.wonder.$post()
    handle((await res.json()) as { view: VillageView } | { error: ApiError })
  }
  async function upgradeColony(colonyId: string, building: ColonyBuilding | 'wall') {
    const res = await client.village.colonies[':colonyId'].upgrade.$post({
      param: { colonyId },
      json: { building },
    })
    handle((await res.json()) as { view: VillageView } | { error: ApiError })
  }
  async function train(unit: Unit, count: number, instant = false) {
    const res = await client.village.train.$post({
      json: { unit, count, ...(instant ? { instant } : {}) },
    })
    handle(await res.json())
  }
  async function hasten(readyAt: number, unit: Unit) {
    const res = await client.village.training.hasten.$post({ json: { readyAt, unit } })
    handle((await res.json()) as { view: VillageView } | { error: ApiError })
  }
  async function customize(style: VillageStyle) {
    const res = await client.village.style.$post({ json: style })
    const body = await res.json()
    if ('error' in body) {
      setStyleError(ERRORS[body.error.code])
      return
    }
    setStyleError(null)
    setDraft(null)
    handle(body)
  }
  function handle(body: { view: VillageView } | { error: ApiError }) {
    if ('error' in body) {
      setError(ERRORS[body.error.code])
    } else {
      setError(null)
      setView(body.view)
    }
  }

  const style = draft ?? view?.style
  const title = (
    <div className="screen-head">
      <div>
        <span className="eyebrow">Votre royaume</span>
        <h1>
          {style ? (
            <span
              className="crest"
              aria-hidden="true"
              style={{ '--banner': BANNER_COLORS[style.banner] } as CSSProperties}
            >
              <Icon name={EMBLEMS[style.emblem]} />
            </span>
          ) : (
            <Entity kind="village" />
          )}{' '}
          {view?.name ?? 'Royaumes'}
        </h1>
        {view && titleOf(view.rank) && (
          <span className="title-chip">
            <Icon name="crown" /> {titleOf(view.rank)}
          </span>
        )}
        {view?.lifestyle && (
          <span className="title-chip" title={LIFESTYLE_TEXTS[view.lifestyle].bonus}>
            <Icon name="star" /> {LIFESTYLE_TEXTS[view.lifestyle].name}
          </span>
        )}
        {style?.motto && <p className="motto">« {style.motto} »</p>}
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

  // Village fondé : stock extrapolé à l'instant courant, puis les sections du village.
  const stock = stockAt(view, now)
  const army = armyAt(view, now)
  const tabs: TabItem<VillageTab>[] = [
    { key: 'batiments', label: 'Bâtiments', icon: 'castle' },
    {
      key: 'caserne',
      label: 'Caserne',
      icon: 'tent',
      badge: UNITS.reduce((sum, unit) => sum + army[unit], 0) || undefined,
    },
    {
      key: 'colonies',
      label: 'Colonies',
      icon: 'houses',
      badge: String(view.colonies.length),
    },
    {
      key: 'blason',
      label: 'Blason & terres',
      icon: 'pennant',
      badge: view.tiles.length || undefined,
    },
  ]
  const _labels = Object.fromEntries(BUILDINGS.map((b) => [b, look(b).label]))
  return (
    <>
      {title}
      {view.civ && (
        <>
          <EraPanel view={view} stock={stock} onReply={(r) => handle(r as never)} />
          <CivTerritory view={view} stock={stock} onReply={(r) => handle(r as never)} />
        </>
      )}
      {!view.civ && view.placesBuildings && view.home ? (
        <section className="panel capital" aria-label="Carte de la capitale">
          <CapitalMap
            home={view.home}
            seed={view.seed}
            placements={view.placements}
            selected={selected}
            candidates={
              placing
                ? placementCandidates(placing, view.home, view.seed, [
                    ...(Object.values(view.placements) as string[]),
                    ...view.colonies.map((colony) => colony.tileId),
                  ])
                : undefined
            }
            onPick={(tileId) => placing && build(placing, tileId)}
          />
          <p className="muted">
            {placing
              ? `Choisissez la case de votre ${look(placing).label.toLowerCase()} : le pourcentage est son bonus de production, selon le terrain de la case et de ses voisines.`
              : `Chaque bâtiment se bâtit sur une case à ${BUILD_RADIUS} cases au plus de la capitale. Son terrain favori, sous lui et autour, en augmente la production.`}
          </p>
          {placing && (
            <button type="button" className="ghost" onClick={() => setPlacing(null)}>
              Annuler
            </button>
          )}
        </section>
      ) : null}

      {view.placesBuildings && (
        <section className="panel wonder" aria-label="Merveille">
          <h2>
            <Icon name="columns" /> Merveille
          </h2>
          {view.wonder.builtAt ? (
            <p>
              Votre Merveille domine la capitale : la victoire de Prospérité vous revient, si la
              partie la compte.
            </p>
          ) : (
            <>
              <p className="muted">
                Son achèvement donne la victoire de Prospérité.{' '}
                {view.civ
                  ? 'Elle demande l’ère industrielle.'
                  : `Il demande la scierie, la carrière, la mine, la ferme et la fonderie au niveau ${view.wonder.level}.`}
              </p>
              <Cost cost={view.wonder.cost} stock={stock} />
              <button
                type="button"
                disabled={
                  (view.civ
                    ? view.civ.era < WONDER_ERA
                    : WONDER_BUILDINGS.some((b) => view.levels[b] < view.wonder.level)) ||
                  !canAfford(stock, view.wonder.cost)
                }
                onClick={buildWonder}
              >
                Achever la Merveille
              </button>
            </>
          )}
        </section>
      )}

      <Tabs items={tabs} value={tab} onChange={setTab} label="Sections du village" />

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

      {tab === 'batiments' && (
        <section className="panel" aria-label="Bâtiments">
          <motion.div className="buildings" variants={stagger} initial="hidden" animate="show">
            {BUILDINGS.filter((b) =>
              // Règles des ères : les bâtiments de production sont des aménagements, bâtis sur
              // la carte du territoire ; ici restent les bâtiments uniques.
              view.civ ? !IMPROVEMENTS.includes(b) : b !== 'library' && b !== 'chapel',
            ).map((b) => {
              const eraLocked = view.civ !== null && BUILDING_ERA[b] > view.civ.era
              const cap = view.civ ? view.civ.levelCap : MAX_LEVEL
              const level = view.levels[b]
              const cost = level >= cap || eraLocked ? null : view.nextCosts[b]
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
                        <Icon name={look(b).icon} />
                      </span>
                      <span>
                        <span className="b-name">{look(b).label}</span>
                        <p className="b-desc">{DESCRIPTIONS[b]}</p>
                        {view.placements[b] && (
                          <p className="b-desc">
                            {placementLabel(view.placements[b], view.seed)}
                            {(view.bonuses[b] ?? 0) > 0 &&
                              ` · +${Math.round((view.bonuses[b] ?? 0) * 100)} % de production`}
                          </p>
                        )}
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
                        {eraLocked
                          ? ERA_NAMES[ERAS[BUILDING_ERA[b]] ?? 'antiquity']
                          : level === 0
                            ? 'À bâtir'
                            : `Niv. ${level} / ${cap}`}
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
                    <span className="cost-block">
                      {cost ? (
                        <>
                          <Cost cost={cost} stock={stock} />
                          <Affordability cost={cost} stock={stock} rates={view.ratesPerMinute} />
                        </>
                      ) : (
                        <span className="badge" data-tone="ok">
                          {eraLocked
                            ? 'Ère à atteindre'
                            : level >= MAX_LEVEL
                              ? 'Niveau maximum'
                              : 'Plafond de l’ère'}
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
        </section>
      )}

      {tab === 'caserne' && (
        <Barracks
          userId={userId}
          view={view}
          stock={stock}
          now={now}
          onTrain={train}
          onHasten={hasten}
        />
      )}

      {tab === 'colonies' && <ColoniesPanel view={view} stock={stock} onUpgrade={upgradeColony} />}

      {tab === 'blason' && (
        <StylePanel
          saved={view.style}
          draft={draft}
          onChange={setDraft}
          onSave={customize}
          error={styleError}
          lands={view.tiles}
          seed={view.seed}
        />
      )}
    </>
  )
}

/** Noms des couleurs de bannière. */
const COLOR_LABELS: Record<keyof typeof BANNER_COLORS, string> = {
  crimson: 'cramoisi',
  azure: 'azur',
  emerald: 'émeraude',
  gold: 'or',
  violet: 'violet',
  ember: 'braise',
  ivory: 'ivoire',
  night: 'nuit',
  pink: 'rose',
}

const EMBLEM_LABELS: Record<keyof typeof EMBLEMS, string> = {
  castle: 'château',
  fortress: 'forteresse',
  lion: 'lion',
  sabertooth: 'tigre à dents de sabre',
  cat: 'chat',
  wolf: 'loup',
  howl: 'loup hurlant',
  direwolf: 'loup sombre',
  dragon: 'dragon',
  wyvern: 'vouivre',
  eagle: 'aigle',
  raptor: "tête d'aigle",
  tree: 'chêne',
  grove: 'chêne sacré',
  branch: 'rameau',
  sun: 'soleil',
  star: 'astre',
  rays: 'rayons',
  moon: 'lune',
  eclipse: 'éclipse',
}

/**
 * Atelier du blason : couleur de la bannière, emblème et devise. Chaque choix se voit
 * aussitôt ; il n'est enregistré qu'à la validation.
 */
function StylePanel({
  saved,
  draft,
  onChange,
  onSave,
  error,
  lands,
  seed,
}: {
  saved: VillageStyle
  draft: VillageStyle | null
  onChange: (style: VillageStyle | null) => void
  onSave: (style: VillageStyle) => void
  error: string | null
  lands: VillageView['tiles']
  /** Graine de la carte, dont découle le terrain des terres. */
  seed: number
}) {
  const style = draft ?? saved
  const set = (patch: Partial<VillageStyle>) => onChange({ ...style, ...patch })
  const bonus: Partial<Stock> = {}
  for (const land of lands) {
    for (const [r, n] of Object.entries(land.yield)) {
      bonus[r as keyof Stock] = (bonus[r as keyof Stock] ?? 0) + (n ?? 0)
    }
  }
  return (
    <section className="panel style-panel" aria-label="Apparence du village">
      <div className="style-grid">
        <div>
          <h2>Blason et apparence</h2>
          <fieldset className="swatches">
            <legend>Bannière</legend>
            {(Object.keys(BANNER_COLORS) as (keyof typeof BANNER_COLORS)[]).map((color) => (
              <button
                key={color}
                type="button"
                className="swatch"
                aria-label={`Bannière ${COLOR_LABELS[color]}`}
                title={COLOR_LABELS[color]}
                aria-pressed={style.banner === color}
                style={{ background: BANNER_COLORS[color] }}
                onClick={() => set({ banner: color })}
              />
            ))}
          </fieldset>
          <fieldset className="swatches">
            <legend>Emblème</legend>
            {(Object.keys(EMBLEMS) as (keyof typeof EMBLEMS)[]).map((emblem) => (
              <button
                key={emblem}
                type="button"
                className="swatch emblem"
                style={{ '--banner': BANNER_COLORS[style.banner] } as CSSProperties}
                aria-label={`Emblème ${EMBLEM_LABELS[emblem]}`}
                title={EMBLEM_LABELS[emblem]}
                aria-pressed={style.emblem === emblem}
                onClick={() => set({ emblem })}
              >
                <Icon name={EMBLEMS[emblem]} />
              </button>
            ))}
          </fieldset>
          <label className="motto-field">
            Devise
            <input
              value={style.motto}
              maxLength={MOTTO_MAX}
              placeholder="Par le fer et le blé"
              onChange={(e) => set({ motto: e.target.value })}
            />
          </label>
          <div className="row">
            <motion.button
              type="button"
              disabled={!draft}
              whileTap={{ scale: 0.95 }}
              onClick={() => draft && onSave(draft)}
            >
              Enregistrer
            </motion.button>
            {draft && (
              <button type="button" className="ghost" onClick={() => onChange(null)}>
                Annuler
              </button>
            )}
          </div>
          {error && (
            <p className="error" role="status">
              {error}
            </p>
          )}
        </div>
        <div className="lands">
          <h2>Terres conquises</h2>
          {lands.length === 0 ? (
            <p className="muted">
              Aucune case tenue. Envoyez une expédition depuis la <Link href="/war">carte</Link>{' '}
              pour revendiquer forêts, champs et filons.
            </p>
          ) : (
            <>
              <p className="muted">
                {lands.length} case{lands.length > 1 ? 's' : ''} · production en plus :
              </p>
              <div className="costs">
                {Object.entries(bonus).map(([r, n]) => (
                  <span key={r} className="cost">
                    <Entity kind={r} /> +{n}/min
                  </span>
                ))}
              </div>
              <ul className="land-list">
                {lands.map((land) => {
                  const hex = hexOf(land.tileId)
                  return (
                    <li key={land.tileId}>
                      <span>{hex ? TERRAIN_LABELS[terrainOf(hex, seed)] : land.tileId}</span>
                      <span className="muted">case {land.tileId}</span>
                    </li>
                  )
                })}
              </ul>
              <Link href="/war">Gérer les garnisons →</Link>
            </>
          )}
        </div>
      </div>
    </section>
  )
}

/**
 * Colonies du joueur : chacune bâtit les bâtiments de production du village principal,
 * jusqu'à la moitié de leur niveau là-bas. Elles se fondent depuis la carte, sur
 * une case tenue.
 */
function ColoniesPanel({
  view,
  stock,
  onUpgrade,
}: {
  view: VillageView
  stock: Stock
  onUpgrade: (colonyId: string, building: ColonyBuilding | 'wall') => void
}) {
  const settled = new Set(view.colonies.map((colony) => colony.tileId))
  const free = view.tiles.filter((tile) => !settled.has(tile.tileId))
  return (
    <section className="panel" aria-label="Colonies">
      <div className="screen-head" style={{ marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>
          <Icon name="houses" /> Colonies <span className="badge">{view.colonies.length}</span>
        </h2>
        {view.nextColonyCost && (
          <span className="cost-block">
            <span className="muted">Prochaine colonie :</span>
            <Cost cost={view.nextColonyCost} stock={stock} />
            <Affordability cost={view.nextColonyCost} stock={stock} rates={view.ratesPerMinute} />
          </span>
        )}
      </div>
      {view.colonies.length === 0 && (
        <p className="muted">
          Une colonie se fonde sur une case que vous tenez. Elle produit en plus du village, et ses
          expéditions portent plus loin sur la carte.
        </p>
      )}
      {view.nextColonyCost && (
        <p className="muted">
          {free.length > 0 ? (
            <>
              {free.length} case{free.length > 1 ? 's' : ''} tenue{free.length > 1 ? 's' : ''} peu
              {free.length > 1 ? 'vent' : 't'} accueillir une colonie :{' '}
              <Link href="/war">choisissez-la sur la carte →</Link>
            </>
          ) : (
            <>
              Revendiquez d'abord une case depuis la <Link href="/war">carte</Link>.
            </>
          )}
        </p>
      )}
      <div className="colonies">
        {view.colonies.map((colony) => (
          <ColonyCard
            key={colony.colonyId}
            colony={colony}
            seed={view.seed}
            stock={stock}
            onUpgrade={onUpgrade}
            civ={view.civ !== null}
          />
        ))}
      </div>
    </section>
  )
}

/** Fiche d'une colonie : production, et bâtiments plafonnés par le village principal. */
function ColonyCard({
  colony,
  seed,
  stock,
  onUpgrade,
  civ = false,
}: {
  colony: ColonyView
  seed: number
  stock: Stock
  onUpgrade: (colonyId: string, building: ColonyBuilding | 'wall') => void
  /** Règles des ères : la production du bourg vient de ses aménagements, posés autour de lui. */
  civ?: boolean
}) {
  const at = hexOf(colony.tileId)
  const rates = Object.entries(colony.ratesPerMinute).filter(([, n]) => n > 0)
  // Bâtiments de la colonie ; un bourg bâtit en plus son rempart.
  const rows: {
    building: ColonyBuilding | 'wall'
    level: number
    cap: number
    cost: Partial<Stock> | null
  }[] = (civ ? [] : COLONY_BUILDINGS).map((building) => ({
    building,
    level: colony.levels[building],
    cap: colony.caps[building],
    cost: colony.nextCosts[building],
  }))
  if (colony.wall) rows.push({ building: 'wall', ...colony.wall, cost: colony.wall.nextCost })
  return (
    <motion.article
      className="colony"
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
    >
      <header>
        <div>
          <strong>
            {colony.borough && <Icon name="castle" />} {colony.name}
          </strong>
          {colony.borough && <span className="title-chip">Bourg</span>}
          {colony.borough && (
            <span className="muted"> · garnison de {headcount(colony.garrison)}</span>
          )}
          <span className="muted">
            {' '}
            · {at ? TERRAIN_LABELS[terrainOf(at, seed)] : 'Case'} {colony.tileId}
          </span>
        </div>
        <span className="costs">
          {rates.length === 0 ? (
            <span className="muted">Aucune production</span>
          ) : (
            rates.map(([r, n]) => (
              <span key={r} className="cost">
                <Entity kind={r} /> +{n}/min
              </span>
            ))
          )}
        </span>
      </header>
      {civ && (
        <p className="muted">
          {colony.borough
            ? `Ses bâtiments se posent sur les cases que vous contrôlez autour de lui : choisissez « ${colony.name} » sur la carte du territoire de l’onglet Village, ou bâtissez depuis la Carte.`
            : 'Unifiez son territoire : devenue bourg, elle bâtit autour d’elle.'}
        </p>
      )}
      <ul className="colony-buildings">
        {rows.map(({ building, level, cap, cost }) => {
          return (
            <li key={building}>
              <span className="b-icon" aria-hidden="true">
                <Icon name={look(building).icon} />
              </span>
              <span className="colony-b-name">
                {look(building).label}
                <small className="muted">
                  Niv. {level} / {cap}
                </small>
              </span>
              <span className="costs">
                {cost ? (
                  <Cost cost={cost} stock={stock} />
                ) : (
                  <span className="muted" title="Améliorez ce bâtiment au village principal">
                    Plafond atteint
                  </span>
                )}
              </span>
              <motion.button
                type="button"
                disabled={!canAfford(stock, cost)}
                whileTap={{ scale: 0.94 }}
                onClick={() => onUpgrade(colony.colonyId, building)}
              >
                {level === 0 ? 'Bâtir' : 'Améliorer'}
              </motion.button>
            </li>
          )
        })}
      </ul>
    </motion.article>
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
    campaigns.filter((c) => now >= c.returnsAt).length +
    (view?.expeditions ?? []).filter((e) => now >= e.arrivesAt).length
  // Une relecture par échéance atteinte, et une seconde quelques secondes plus tard, qui
  // couvre une distribution encore en cours.
  useEffect(() => {
    if (due === 0) return
    refresh()
    const timer = setTimeout(refresh, 3_000)
    return () => clearTimeout(timer)
  }, [due, refresh])
}

/** Motifs de refus d'une unification, tels que le joueur les lit. */
const UNIFY_ERRORS: Record<string, string> = {
  NOT_CONTROLLED: 'Toutes les cases du territoire ne sont pas encore à vous.',
  VILLAGE_FIRST: "Unifiez d'abord le territoire de votre village.",
  ALREADY_UNIFIED: 'Ce territoire est déjà unifié.',
  NOTHING_TO_UNIFY: 'Aucune terre reliée à unifier pour le moment.',
  TITLE_REQUIRED: 'Il faut le titre de roi pour unifier le royaume.',
}

/**
 * Unification du territoire autour du village ou d'une colonie : avancement (cases tenues sur
 * cases à tenir), puis bouton d'unification une fois toutes les cases tenues.
 */
/** Présentation de chaque décision : nom, icône et effet. */
const DECISION_TEXTS = {
  'unify-realm': {
    icon: 'crown',
    name: 'Unifier le royaume',
    text: 'Toutes les terres que vous tenez, reliées à l’un de vos territoires unifiés (village, bourg ou terres unifiées, où qu’ils soient) par des cases gardées par vos troupes ou par vos colonies, deviennent des terres unifiées : elles vous appartiennent pour de bon, et leurs garnisons sont dissoutes. L’eau tenue par vos flottes s’unifie aussi, et la côte libre de vos terres vous revient.',
    confirm: 'Les garnisons de ces terres seront dissoutes.',
  },
  'recall-garrisons': {
    icon: 'shield',
    name: 'Rappeler les garnisons',
    text: 'Toutes les troupes qui gardent vos cases (hors terres unifiées) rentrent aussitôt au village. Les cases redeviennent libres.',
    confirm: 'Ces cases redeviendront libres, à la merci de vos voisins.',
  },
  tax: {
    icon: 'gi-gold',
    name: 'Lever l’impôt',
    text: `Vos terres unifiées paient l’impôt : ${TAX_GOLD_PER_LAND} or par terre. Une fois toutes les ${DECISION_COOLDOWN_MS.tax / 3_600_000} heures.`,
    confirm: null,
  },
  levy: {
    icon: 'swords',
    name: 'Lever le ban',
    text: `Vos terres unifiées fournissent chacune ${LEVY_SOLDIERS_PER_LAND} fantassin${LEVY_SOLDIERS_PER_LAND > 1 ? 's' : ''}, aussitôt dans votre armée, contre leur nourriture. Une fois par jour.`,
    confirm: null,
  },
  feast: {
    icon: 'gi-food',
    name: 'Grand festin',
    text: `Un festin pour vos vassaux : toute votre production augmente de ${Math.round(FEAST_BONUS * 100)} % pendant ${FEAST_MS / 3_600_000} heures. Une fois par jour.`,
    confirm: null,
  },
  alms: {
    icon: 'cross',
    name: 'Faire l’aumône',
    text: 'De l’or pour les pauvres et les monastères : votre piété grandit. Toutes les 12 heures.',
    confirm: null,
  },
  pilgrimage: {
    icon: 'cross',
    name: 'Partir en pèlerinage',
    text: 'Piété et prestige, mais votre production baisse de 20 % pendant les 12 heures de votre absence. Tous les deux jours.',
    confirm: null,
  },
  castle: {
    icon: 'castle',
    name: 'Bâtir un château',
    text: 'Votre rempart gagne un niveau, et votre capitale se défend 20 % mieux, pour de bon. Une seule fois.',
    confirm: null,
  },
  ducal_levy: {
    icon: 'swords',
    name: 'Convoquer le ban ducal',
    text: 'Chacun de vos bourgs fournit vingt fantassins, sans nourriture, contre du prestige. Tous les deux jours.',
    confirm: null,
  },
  coronation: {
    icon: 'crown',
    name: 'Se faire couronner',
    text: 'Un sacre fastueux : +10 % de production pour de bon, et un grand prestige. Une seule fois.',
    confirm: null,
  },
  grand_project: {
    icon: 'star',
    name: 'Achever le Grand Projet',
    text: 'À la dernière ère : une œuvre de savoir sans égale. Elle donne la victoire scientifique, si elle compte dans la partie.',
    confirm: null,
  },
  holy_city: {
    icon: 'cross',
    name: 'Fonder la Sainte Cité',
    text: 'Demande 3 000 de piété. Tenue 24 heures avec sa capitale debout, elle donne la victoire religieuse, si elle compte dans la partie.',
    confirm: null,
  },
  imperial_reform: {
    icon: 'laurel',
    name: 'Réforme impériale',
    text: 'Vos gouverneurs gagnent 10 de loyauté, pour de bon. Une seule fois.',
    confirm: null,
  },
} as const

/**
 * Décisions du village, à la manière des grandes stratégies : ouvertes après l'unification du
 * territoire du village principal. Celles du Territoire (unifier le royaume, rappeler les
 * garnisons), puis celles du Village (impôt, levée du ban, festin), avec leur délai.
 */
function Decisions({
  view,
  now,
  position,
  onView,
  onDone,
}: {
  view: VillageView
  now: number
  position: number | undefined
  onView: (view: VillageView) => void
  onDone: () => void
}) {
  const { decisions, refresh } = useDecisions(position)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const unlocked = view.decisions.some((decision) => decision.unlocked)
  const stock = stockAt(view, now)

  async function takeTerritory(id: 'unify-realm' | 'recall-garrisons', count: number) {
    const texts = DECISION_TEXTS[id]
    const sure = window.confirm(
      `${texts.name} ?\n\n${count} case${count > 1 ? 's' : ''} : ${texts.confirm}`,
    )
    if (!sure) return
    setBusy(id)
    const error = await takeTerritoryDecision(id)
    setBusy(null)
    setMessage(
      error
        ? { ok: false, text: UNIFY_ERRORS[error] ?? 'La décision n’a pas pu être prise.' }
        : { ok: true, text: `${texts.name} : c’est fait.` },
    )
    refresh()
    onDone()
  }

  async function takeVillage(id: VillageDecisionView['id']) {
    setBusy(id)
    const res = await client.village.decisions[':decision'].$post({ param: { decision: id } })
    const body = (await res.json()) as { view: VillageView } | { error: ApiError }
    setBusy(null)
    if ('error' in body) {
      setMessage({ ok: false, text: ERRORS[body.error.code] ?? 'Décision impossible.' })
      return
    }
    onView(body.view)
    setMessage({ ok: true, text: `${DECISION_TEXTS[id].name} : c’est fait.` })
  }

  return (
    <div className="unify decisions">
      <h3>
        <Icon name="flag" /> Décisions
      </h3>
      {!unlocked && (
        <p className="muted">Disponibles après l'unification du territoire de votre village.</p>
      )}
      {decisions?.map((decision) => {
        const texts = DECISION_TEXTS[decision.id]
        const count = decision.tiles.length
        return (
          <div key={decision.id} className="decision" data-locked={!decision.unlocked}>
            <b>
              <Icon name={texts.icon} /> {texts.name}
            </b>
            <p className="muted">{texts.text}</p>
            {!decision.unlocked && decision.title && unlocked && (
              <p className="muted">
                <Icon name="crown" /> Demande le titre de {decision.title.toLowerCase()}.
              </p>
            )}
            {decision.unlocked && (
              <button
                type="button"
                disabled={busy !== null || count === 0}
                onClick={() => takeTerritory(decision.id, count)}
              >
                {count === 0
                  ? 'Aucune case concernée'
                  : `${texts.name} (${count} case${count > 1 ? 's' : ''})`}
              </button>
            )}
          </div>
        )
      })}
      {view.decisions.map((decision) => {
        const texts = DECISION_TEXTS[decision.id]
        const waiting = decision.readyAt > now
        const gain = Object.keys(decision.gain).length > 0 ? decision.gain : null
        const recruits = decision.units.soldier ?? 0
        const affordable =
          canAfford(stock, decision.cost) || Object.keys(decision.cost).length === 0
        return (
          <div key={decision.id} className="decision" data-locked={!decision.unlocked}>
            <b>
              <Icon name={texts.icon} /> {texts.name}
            </b>
            <p className="muted">{texts.text}</p>
            {!decision.unlocked && decision.rank > 0 && unlocked && (
              <p className="muted">
                <Icon name="crown" /> Demande le titre de{' '}
                {(titleOf(decision.rank) ?? '').toLowerCase()}.
              </p>
            )}
            {decision.unlocked && (
              <>
                <div className="costs">
                  {Object.keys(decision.cost).length > 0 && (
                    <Cost cost={decision.cost} stock={stock} />
                  )}
                  {gain &&
                    Object.entries(gain).map(([r, n]) => (
                      <span key={r} className="cost">
                        <Entity kind={r} /> +{compact(n ?? 0)}
                      </span>
                    ))}
                  {recruits > 0 && (
                    <span className="cost">
                      <Entity kind="soldier" /> +{recruits}
                    </span>
                  )}
                  {(['prestige', 'piety', 'science'] as const).map((kind) => {
                    const amount = decision[kind] ?? 0
                    if (amount === 0) return null
                    const owned =
                      kind === 'science' ? (view.civ?.science ?? 0) : (view.feudal?.[kind] ?? 0)
                    return (
                      <span
                        key={kind}
                        className="cost"
                        data-missing={amount < 0 && owned < -amount ? true : undefined}
                      >
                        <Entity kind={kind} /> {amount > 0 ? `+${amount}` : amount}
                      </span>
                    )
                  })}
                </div>
                {decision.activeUntil && decision.activeUntil > now && (
                  <p className="unify-count">
                    Festin en cours : encore {duration(decision.activeUntil - now)}
                  </p>
                )}
                <button
                  type="button"
                  disabled={busy !== null || waiting || !affordable || decision.done === true}
                  onClick={() => takeVillage(decision.id)}
                >
                  {decision.done
                    ? 'Déjà fait'
                    : waiting
                      ? `Disponible dans ${duration(decision.readyAt - now)}`
                      : texts.name}
                </button>
              </>
            )}
          </div>
        )
      })}
      {message && (
        <p className={message.ok ? 'muted' : 'error'} role="status">
          {message.text}
        </p>
      )}
    </div>
  )
}

function Unification({
  site,
  position,
  onUnified,
  onMissing,
}: {
  site: string
  position: number | undefined
  onUnified: () => void
  /** Cases qui manquent encore, que la carte signale ; vide une fois le panneau fermé. */
  onMissing?: (tileIds: string[]) => void
}) {
  const { status, refresh, loading } = useUnification(site, position)
  const { view: village } = useVillage()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    onMissing?.(status && !status.unified ? status.missing : [])
  }, [status, onMissing])
  useEffect(() => () => onMissing?.([]), [onMissing])
  if (!status) {
    return (
      <div className="unify">
        <h3>
          <Icon name="crown" /> Unifier le territoire
        </h3>
        <p className="muted">
          {loading
            ? 'Recensement des cases du territoire…'
            : 'Territoire indisponible pour le moment : rouvrez ce lieu dans un instant.'}
        </p>
      </div>
    )
  }
  const held = status.required - status.missing.length
  // Règles des ères : le village s'unifie en deux étapes (baron, vicomte), puis chaque bourg
  // compte pour les titres suivants.
  const civ = village?.civ != null
  const boroughs = village?.colonies.filter((c) => c.borough).length ?? 0
  const civNext =
    status.stage !== undefined
      ? status.stage === 0
        ? 'Baron'
        : 'Vicomte'
      : civ && status.kind === 'colony'
        ? (() => {
            const rank = civRank(0, boroughs + 1)
            return rank > status.rank ? titleOf(rank) : null
          })()
        : undefined
  const next = civNext !== undefined ? civNext : titleOf(status.rank + 1)
  const heading = status.stage === 1 && !status.unified ? 'Seconde unification du village' : null
  const ready = status.missing.length === 0 && !status.villageFirst && !status.unified

  async function unify() {
    setBusy(true)
    const result = await unifyTerritory(site)
    setBusy(false)
    if ('error' in result) setError(UNIFY_ERRORS[result.error] ?? 'Unification impossible.')
    else {
      setError(null)
      onUnified()
    }
    refresh()
  }

  return (
    <div className="unify">
      <h3>
        <Icon name="crown" />{' '}
        {status.unified ? 'Territoire unifié' : (heading ?? 'Unifier le territoire')}
      </h3>
      {status.stage === 1 && !status.unified && (
        <p className="muted">
          Première étape faite : vous êtes baron. Étendez maintenant le territoire unifié du village
          à {status.range} cases pour devenir vicomte.
        </p>
      )}
      {status.unified ? (
        <p className="muted">
          Les {status.required} cases à {status.range} cases à la ronde vous appartiennent pour de
          bon{status.kind === 'colony' ? ' : cette colonie est un bourg.' : '.'}
        </p>
      ) : (
        <>
          <p className="muted">
            Tenez toutes les cases occupables à {status.range} cases à la ronde (hors villages,
            colonies, eau, montagne et terres unifiées d'autres seigneurs). Les garnisons
            disparaissent, les cases vous restent pour de bon, et l'eau et la montagne libres du
            territoire vous reviennent aussi
            {status.kind === 'colony' ? ', et la colonie devient un bourg attaquable' : ''}.
          </p>
          <div
            className="unify-bar"
            role="progressbar"
            aria-label="Cases du territoire tenues"
            aria-valuemin={0}
            aria-valuemax={status.required}
            aria-valuenow={held}
          >
            <span
              style={{ transform: `scaleX(${status.required ? held / status.required : 0})` }}
            />
          </div>
          <p className="unify-count">
            {held} / {status.required} cases tenues
            {status.missing.length > 0 && ' (cases manquantes en pointillés sur la carte)'}
            {next && <span className="muted"> · titre suivant : {next}</span>}
          </p>
          {status.villageFirst && (
            <p className="muted">Unifiez d'abord le territoire de votre village.</p>
          )}
          <button type="button" disabled={!ready || busy} onClick={unify}>
            <Icon name="crown" /> Unifier le territoire
          </button>
        </>
      )}
      {error && (
        <p className="error" role="status">
          {error}
        </p>
      )}
    </div>
  )
}

/** Champ de quantité, avec un bouton moins et un bouton plus ; la valeur reste entre min et max. */
function AmountStepper({
  value,
  min,
  max,
  label,
  onChange,
}: {
  value: number
  min: number
  max: number
  label: string
  onChange: (value: number) => void
}) {
  const set = (n: number) => onChange(Math.max(min, Math.min(max, n)))
  return (
    <div className="amount-stepper">
      <button
        type="button"
        className="ghost stepper"
        aria-label={`Une unité de moins : ${label}`}
        disabled={value <= min}
        onClick={() => set(value - 1)}
      >
        −
      </button>
      <input
        className="amount"
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        aria-label={`Nombre d'unités : ${label}`}
        value={value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => set(Number(e.target.value) || min)}
      />
      <button
        type="button"
        className="ghost stepper"
        aria-label={`Une unité de plus : ${label}`}
        disabled={value >= max}
        onClick={() => set(value + 1)}
      >
        +
      </button>
    </div>
  )
}

/** Caserne : armée du village, file d'entraînement et recrutement. */
function Barracks({
  userId,
  view,
  stock,
  now,
  onTrain,
  onHasten,
}: {
  userId: string
  view: VillageView
  stock: Stock
  now: number
  /** Entraîne un lot ; instant : l'achète en or, sans attendre la file. */
  onTrain: (unit: Unit, count: number, instant?: boolean) => void
  /** Termine en or un lot de la file, désigné par sa fin. */
  onHasten: (readyAt: number, unit: Unit) => void
}) {
  const army = armyAt(view, now)
  const queue = view.training
    .filter((batch) => batch.readyAt > now)
    .sort((a, b) => a.readyAt - b.readyAt)
  const barracks = view.levels.barracks
  const [counts, setCounts] = useState<Record<Unit, number>>(() => ({
    ...unitsOf(5),
    knight: 2,
    champion: 2,
    warlord: 1,
    settler: 1,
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
          // Règles des ères : l'unité attend son ère, et parfois une ressource stratégique.
          const eraLock =
            view.civ && UNIT_ERA[unit] > view.civ.era
              ? `${ERA_NAMES[ERAS[UNIT_ERA[unit]] ?? 'antiquity']} requise`
              : null
          const needs = UNIT_SPECIALS[unit]
          const resourceLock =
            view.civ && needs && !view.civ.specials.includes(needs)
              ? `${SPECIAL_TEXTS[needs].name} à exploiter`
              : null
          const civLock = eraLock ?? resourceLock
          const locked = barracks < spec.barracks || civLock !== null
          const count = counts[unit]
          const cost = trainingCost(unit, count)
          // Achat immédiat : l'or du temps d'entraînement, majoré par les achats en or passés de
          // cette unité, en plus des ressources du lot.
          const factor = view.instantFactors?.[unit] ?? 1
          const gold = goldWithFactor(count * view.trainingMs[unit], factor)
          const instantCost = { ...cost, gold: (cost.gold ?? 0) + gold }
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
                  <Icon name={look(unit).icon} />
                </span>
                <span>
                  <span className="b-name">
                    {(view.civ && unitNameAt(unit, view.civ.era)) || look(unit).label}
                  </span>
                  <p className="b-desc">
                    {UNIT_DESCRIPTIONS[unit]}
                    {view.civ && view.civ.era > 0 && (
                      <> · +{Math.round((eraMight(view.civ.era) - 1) * 100)} % (ère)</>
                    )}
                  </p>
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
                  {civLock ?? `Caserne niveau ${spec.barracks} requise`}
                </span>
              ) : (
                <>
                  <div className="cost-block">
                    <Cost
                      cost={{ ...cost, ...(item ? { [item]: count } : {}) }}
                      stock={{ ...stock, ...(item ? { [item]: owned } : {}) }}
                    />
                    <Affordability
                      cost={{ ...cost, ...(item ? { [item]: count } : {}) }}
                      stock={{ ...stock, ...(item ? { [item]: owned } : {}) }}
                      rates={view.ratesPerMinute}
                    />
                  </div>
                  <div className="row">
                    <AmountStepper
                      value={count}
                      min={1}
                      max={MAX_BATCH}
                      label={look(unit).label}
                      onChange={(n) => setCounts({ ...counts, [unit]: n })}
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
                  <motion.button
                    type="button"
                    className="ghost buy-now"
                    disabled={!canAfford(stock, instantCost) || lacksItems}
                    whileTap={{ scale: 0.94 }}
                    title={`L'or remplace le temps d'entraînement ; les ressources restent dues. Chaque achat en or de cette unité renchérit le suivant de ${Math.round((INSTANT_PRICE_GROWTH - 1) * 100)} %.`}
                    onClick={() => onTrain(unit, count, true)}
                  >
                    <Entity kind="gold" /> Acheter maintenant · +{compact(gold)} or
                    {factor > 1.001 && (
                      <span className="muted"> (×{factor.toFixed(2).replace('.', ',')})</span>
                    )}
                  </motion.button>
                </>
              )}
            </motion.article>
          )
        })}
      </motion.div>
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
            {queue.map((batch) => {
              // Or du propre temps restant du lot : il ne commence qu'à la fin du précédent de
              // la file de son unité (chaque unité a sa file).
              const before = queue
                .filter((b) => b.unit === batch.unit && b.readyAt < batch.readyAt)
                .reduce((last, b) => Math.max(last, b.readyAt), now)
              const hastenGold = goldWithFactor(
                batch.readyAt - before,
                view.instantFactors?.[batch.unit] ?? 1,
              )
              return (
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
                  {hastenGold > 0 && (
                    <button
                      type="button"
                      className="ghost hasten"
                      disabled={stock.gold < hastenGold}
                      onClick={() => onHasten(batch.readyAt, batch.unit)}
                    >
                      <Entity kind="gold" /> Terminer · {compact(hastenGold)} or
                    </button>
                  )}
                </motion.li>
              )
            })}
          </AnimatePresence>
        </ul>
      )}
      <BarracksHistory log={view.barracksLog} now={now} />
    </section>
  )
}

/** Issue de chaque lot de l'historique de la caserne. */
const LOG_OUTCOMES = {
  trained: { label: 'Entraînés', tone: 'ok' },
  bought: { label: 'Achetés en or', tone: 'ok' },
  hastened: { label: 'Terminés en or', tone: 'ok' },
  refused: { label: 'Refusés', tone: 'danger' },
} as const

/**
 * Historique de la caserne, replié comme celui de la Forge : les lots terminés, achetés ou
 * refusés, du plus récent au plus ancien. Les lots encore en file n'y figurent pas.
 */
function BarracksHistory({ log, now }: { log: BarracksRecord[]; now: number }) {
  const done = log
    .filter((record) => record.outcome !== 'trained' || record.readyAt <= now)
    .sort((a, b) => b.readyAt - a.readyAt)
  return (
    <details className="fold barracks-history">
      <summary>
        <h3>Historique</h3>
        <span className="badge">{done.length}</span>
      </summary>
      {done.length === 0 && <p className="muted">Aucun lot terminé.</p>}
      <ul className="offers">
        <AnimatePresence initial={false}>
          {done.map((record) => {
            const outcome = LOG_OUTCOMES[record.outcome]
            return (
              <motion.li
                key={`${record.outcome}-${record.unit}-${record.readyAt}`}
                layout
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={SPRING}
              >
                <span>
                  <Entity kind={record.unit} /> {record.count} × {look(record.unit).label}
                </span>
                <span className="badge" data-tone={outcome.tone}>
                  {outcome.label}
                  {record.gold ? ` · ${compact(record.gold)} or` : ''}
                  {record.outcome === 'refused' && record.equipment
                    ? ` : il manquait ${record.missing ?? 0} ${look(record.equipment).label.toLowerCase()}${(record.missing ?? 0) > 1 ? 's' : ''}, ressources rendues`
                    : ''}
                </span>
                <span className="muted">
                  {new Date(record.readyAt).toLocaleTimeString('fr-FR', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </motion.li>
            )
          })}
        </AnimatePresence>
      </ul>
    </details>
  )
}

// ---------------------------------------------------------------------------
// Guerre
// ---------------------------------------------------------------------------

/** Armée vide, point de départ du formulaire d'attaque. */
const NO_UNITS: Army = unitsOf(0)

/** Position d'une armée en marche sur la carte, entre son village et sa cible. */
function marchOf(campaign: Campaign, from: Hex, to: Hex, now: number) {
  // Un raid rappelé rentre : il n'est plus à l'aller.
  const outbound = now < campaign.arrivesAt && campaign.recalledAt === undefined
  const back = campaign.recalledAt ?? campaign.arrivesAt
  const t = outbound
    ? (now - campaign.at) / (campaign.arrivesAt - campaign.at)
    : (now - back) / Math.max(1, campaign.returnsAt - back)
  const p = Math.max(0, Math.min(1, t))
  const [a, b] = outbound ? [from, to] : [to, from]
  return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, outbound, progress: p }
}

/** Curseurs de composition d'une armée, limités aux unités présentes au village. */
function ArmyPicker({
  army: present,
  units,
  onChange,
}: {
  army: Army
  units: Army
  onChange: (units: Army) => void
}) {
  // Le colon ne marche qu'en colonisation : il n'est jamais choisi ici.
  const army = { ...present, settler: 0 }
  const available = UNITS.filter((unit) => army[unit] > 0)
  // Toute l'armée présente est-elle déjà choisie ?
  const whole = available.length > 0 && available.every((unit) => units[unit] >= army[unit])
  if (available.length === 0) {
    return (
      <p className="muted">
        Aucune unité disponible. Entraînez-en à la <Link href="/village#caserne">caserne</Link>.
      </p>
    )
  }
  return (
    <div className="dispatch">
      {available.map((unit) => {
        const count = Math.min(units[unit], army[unit])
        const set = (n: number) =>
          onChange({ ...units, [unit]: Math.max(0, Math.min(army[unit], n)) })
        const label = look(unit).label
        return (
          <div key={unit} className="dispatch-row">
            <span>
              <Entity kind={unit} /> {label}
              <span className="muted"> ({army[unit]})</span>
            </span>
            <div className="dispatch-control">
              <button
                type="button"
                className="ghost stepper"
                aria-label={`Une unité de moins : ${label}`}
                disabled={count === 0}
                onClick={() => set(count - 1)}
              >
                −
              </button>
              <input
                type="range"
                min={0}
                max={army[unit]}
                value={count}
                aria-label={`Nombre d'unités envoyées : ${label}`}
                onChange={(e) => set(Number(e.target.value))}
              />
              <button
                type="button"
                className="ghost stepper"
                aria-label={`Une unité de plus : ${label}`}
                disabled={count >= army[unit]}
                onClick={() => set(count + 1)}
              >
                +
              </button>
            </div>
            <input
              type="number"
              className="dispatch-count"
              inputMode="numeric"
              min={0}
              max={army[unit]}
              value={count}
              aria-label={`Unités envoyées : ${label}`}
              onFocus={(e) => e.target.select()}
              onChange={(e) => set(Number(e.target.value) || 0)}
            />
          </div>
        )
      })}
      {/* Bascule : tout prendre, ou, si tout est déjà pris, tout retirer de la sélection. */}
      <button
        type="button"
        className="ghost"
        aria-pressed={whole}
        onClick={() => onChange(whole ? (unitsOf(0) as Army) : army)}
      >
        {whole ? 'Retirer toute l’armée' : 'Toute l’armée'}
      </button>
    </div>
  )
}

/** Unités réellement envoyées : jamais plus que l'armée présente, et jamais le colon. */
const capped = (units: Army, army: Army) =>
  Object.fromEntries(
    UNITS.map((unit) => [unit, unit === 'settler' ? 0 : Math.min(units[unit], army[unit])]),
  ) as Army

/**
 * Écran de la Carte : carte hexagonale du royaume, terres, raids et expéditions. Un
 * administrateur peut y tirer une nouvelle carte.
 */
/** Rapport des espions (mode de vie Intrigue) : l'armée et le rempart d'un village rival. */
function Spies({ targetId }: { targetId: string }) {
  const [report, setReport] = useState<{ army: Partial<Army>; wall: number } | null>(null)
  useEffect(() => {
    let live = true
    setReport(null)
    client.village.scout[':targetId']
      .$get({ param: { targetId } })
      .then(async (res) => {
        if (live && res.ok) setReport((await res.json()) as { army: Partial<Army>; wall: number })
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [targetId])
  if (!report) return null
  const present = UNITS.filter((u) => (report.army[u] ?? 0) > 0)
  return (
    <p className="spies">
      <Icon name="key" /> Vos espions rapportent :{' '}
      {present.length === 0
        ? 'aucune troupe'
        : present.map((u, i) => (
            <span key={u}>
              {i > 0 && ', '}
              <Entity kind={u} /> {report.army[u]}
            </span>
          ))}{' '}
      · rempart niveau {report.wall}
    </p>
  )
}

export function WarScreen({ userId }: { userId: string }) {
  const { view, setView, refresh, status } = useVillage()
  // Sous une fenêtre, la carte ne se voit plus : ses marches avancent bien moins souvent.
  const covered = useWorldCovered()
  const now = useNow(covered ? 5_000 : 500)
  // Volet replié : seuls ses boutons restent, la carte se voit en entier (téléphone surtout).
  const [folded, setFolded] = useState(false)
  // Onglet ouvert dans la fiche de ce qui est choisi sur la carte.
  const [ficheTab, setFicheTab] = useState('main')
  // Sur un téléphone, le volet part replié : la carte d'abord.
  useEffect(() => {
    if (window.matchMedia('(max-width: 760px)').matches) setFolded(true)
  }, [])
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  // Menu ouvert dans le volet de la carte, quand aucune case n'est choisie.
  const [menu, setMenu] = useState<'army' | 'marches' | 'reports'>('army')
  const [units, setUnits] = useState<Army>(NO_UNITS)
  const [detail, setDetail] = useState<TileDetail | null>(null)
  const [colonyName, setColonyName] = useState('')
  // Chemin tracé par le joueur, case par case ; null : le plus court chemin est suivi.
  const [drawn, setDrawn] = useState<string[] | null>(null)
  const [drawing, setDrawing] = useState(false)
  // Cases qui manquent à l'unification du territoire choisi, signalées sur la carte.
  const [missing, setMissing] = useState<string[]>([])
  // Départ d'un colon en préparation, vers la case choisie : la marche n'a pas de portée.
  const [settling, setSettling] = useState(false)
  const [joining, setJoining] = useState(false)
  const { map, refresh: refreshMap } = useWorldMap()
  const { territory, refresh: refreshTerritory } = useTerritory(gameOf(userId))

  // Une expédition arrivée change la carte des terres : elle est relue avec le village.
  const arrived = (view?.expeditions ?? []).filter((e) => now >= e.arrivesAt).length
  useEffect(() => {
    if (arrived === 0) return
    const timer = setTimeout(refreshTerritory, 1_500)
    return () => clearTimeout(timer)
  }, [arrived, refreshTerritory])

  // Case du village : celle choisie à la fondation, ou, pour un village plus ancien, celle
  // que donne l'identifiant du joueur.
  // Graine de la carte, dont découle le terrain de chaque case.
  const seed = view?.seed ?? 0
  const homeX = view?.home?.x
  const homeY = view?.home?.y
  const homeAt = useMemo<Hex>(
    () =>
      homeX !== undefined && homeY !== undefined ? { x: homeX, y: homeY } : coordinatesOf(userId),
    [homeX, homeY, userId],
  )

  // Lieux d'où partent les expéditions : le village, puis chaque colonie, avec leur portée.
  // Les terres unifiées portent en plus les expéditions jusqu'aux deux cases qui les entourent.
  const colonyTiles = (view?.colonies ?? []).map((colony) => colony.tileId).join(',')
  const unifiedTiles = (territory?.tiles ?? [])
    .filter((tile) => tile.unified && tile.ownerId === userId)
    .map((tile) => tile.tileId)
    .join(',')
  const unplaced = view?.unplaced === true
  const settlements = useMemo<Settlement[]>(() => {
    // Un village qui n'a pas encore rejoint la carte n'a aucun lieu d'où partir.
    if (unplaced) return []
    const at = (ids: string) =>
      ids
        .split(',')
        .map((tileId) => hexOf(tileId))
        .filter((hex): hex is Hex => hex !== null)
    return [
      { hex: homeAt, range: EXPEDITION_RANGE },
      ...at(colonyTiles).map((hex) => ({ hex, range: COLONY_RANGE })),
      ...at(unifiedTiles).map((hex) => ({ hex, range: UNIFIED_REACH })),
    ]
  }, [homeAt, colonyTiles, unifiedTiles, unplaced])

  // Données de la carte, gardées d'un rendu à l'autre : ses calques ne se redessinent que
  // lorsqu'elles changent.
  const placements = view?.placements
  const improvements = view?.civ?.improvements
  const mapBuildings = useMemo(
    () => [
      ...Object.entries(placements ?? {}).map(([building, tileId]) => ({
        tileId: tileId as string,
        icon: look(building).icon,
        label: look(building).label,
      })),
      ...(improvements ?? []).map((i) => ({
        tileId: i.tileId,
        icon: look(i.building).icon,
        label: `${look(i.building).label} niv. ${i.level}`,
      })),
    ],
    [placements, improvements],
  )
  const marches = territory?.marches
  const marchesAbroad = useMemo(
    () => (marches ?? []).filter((m) => m.playerId !== userId),
    [marches, userId],
  )
  const villages = useMemo(() => map?.villages ?? [], [map])
  /** Case du village d'un joueur, telle que la carte la donne. */
  const positionOf = (playerId: string): Hex =>
    villages.find((village) => village.playerId === playerId) ?? coordinatesOf(playerId)
  const colonies = useMemo(() => map?.colonies ?? [], [map])
  const tiles = useMemo(() => territory?.tiles ?? [], [territory])
  const others = villages.filter((village) => !village.me)
  const online = others.filter((village) => village.online).length
  const mine = tiles.filter((tile) => tile.ownerId === userId)

  const hex = selected ? hexOf(selected) : null
  const village = hex ? villages.find((v) => v.x === hex.x && v.y === hex.y) : undefined
  const owned = tiles.find((tile) => tile.tileId === selected)
  const colonyHere = colonies.find((colony) => colony.tileId === selected)
  /** Bourg rival choisi : il s'attaque comme un village. */
  const boroughTarget = colonyHere && !colonyHere.me && colonyHere.borough ? colonyHere : null
  /** Village ou bourg rival choisi : la cible d'un raid. */
  const raidTarget = (village && !village.me ? village : null) ?? boroughTarget
  const ownedGarrison = owned?.ownerId === userId ? owned.garrison : null

  // Composition de la garnison d'une case du joueur, demandée lorsqu'il la choisit.
  useEffect(() => {
    setDetail(null)
    if (!selected || ownedGarrison === null) return
    let live = true
    tileDetail(selected).then((tile) => live && setDetail(tile))
    return () => {
      live = false
    }
  }, [selected, ownedGarrison])

  function choose(tileId: string) {
    setError(null)
    setFolded(false)
    setFicheTab('main')
    if (drawing) {
      extendRoute(tileId)
      return
    }
    setSelected(tileId)
    setDrawn(null)
    setSettling(false)
  }

  /** Ouvre un menu dans le panneau de droite. */
  function openMenu(next: 'army' | 'marches' | 'reports') {
    setError(null)
    setFolded(false)
    setSelected(null)
    setDrawing(false)
    setDrawn(null)
    setSettling(false)
    setMenu(next)
  }

  /** Revient au menu : plus de case choisie, ni de chemin en cours de tracé. */
  function close() {
    setError(null)
    setSelected(null)
    setDrawing(false)
    setDrawn(null)
    setSettling(false)
  }

  /**
   * Tracé du chemin : une case voisine de la dernière s'ajoute (la première doit toucher le
   * village ou une colonie) ; un clic sur la dernière case la retire. La case visée est la
   * dernière du chemin.
   */
  function extendRoute(tileId: string) {
    const hex = hexOf(tileId)
    if (!hex || !view) return
    const picked = capped(units, armyAt(view, now))
    const sappers = picked.sapper ?? 0
    const afloat = isAfloat(settling ? { ...picked, settler: 1 } : picked)
    const path = drawn ?? []
    const last = path.at(-1)
    if (last === tileId) {
      const shorter = path.slice(0, -1)
      setDrawn(shorter)
      if (shorter.at(-1)) setSelected(shorter.at(-1) as string)
      return
    }
    const from = last ? hexOf(last) : null
    const touches = from
      ? hexDistance(from, hex) === 1
      : settlements.some((place) => hexDistance(place.hex, hex) === 1)
    if (!touches) {
      setError(
        from
          ? 'Choisissez une case voisine de la dernière du chemin.'
          : 'Le chemin commence sur une case voisine de votre village ou d’une colonie.',
      )
      return
    }
    if (path.includes(tileId) || path.length >= MAX_RAID_MARCH) return
    if (!canEnter(hex, sappers, seed, afloat)) {
      setError(
        terrainOf(hex, seed) === 'mountain'
          ? 'Il faut au moins 2 sapeurs dans l’armée pour franchir la montagne.'
          : 'L’eau ne se franchit qu’en flotte : des navires qui portent toutes vos troupes.',
      )
      return
    }
    setDrawn([...path, tileId])
    setSelected(tileId)
  }

  function answer(body: { view: VillageView } | { error: ApiError }) {
    if ('error' in body) {
      setError(ERRORS[body.error.code])
      return false
    }
    setError(null)
    setView(body.view)
    setUnits(NO_UNITS)
    return true
  }

  async function launch(
    targetId: string,
    army: Army,
    path?: string[],
    site?: string,
    conquest = false,
  ) {
    const res = await client.village.raids.$post({
      json: {
        targetId,
        units: capped(units, army),
        ...(path ? { path } : {}),
        ...(site ? { site } : {}),
        ...(conquest ? { conquest } : {}),
      },
    })
    if (answer((await res.json()) as { view: VillageView } | { error: ApiError })) {
      setDrawn(null)
      setDrawing(false)
      refreshMap()
    }
  }

  /** Envoie des renforts à la garnison d'un bourg : ils marchent depuis un autre lieu. */
  async function reinforce(colonyId: string, army: Army) {
    const res = await client.village.colonies[':colonyId'].garrison.$post({
      param: { colonyId },
      json: { units: capped(units, army) },
    })
    answer((await res.json()) as { view: VillageView } | { error: ApiError })
  }

  /** Rappelle la garnison d'un bourg au village. */
  async function recallBoroughGarrison(colonyId: string) {
    const res = await client.village.colonies[':colonyId'].garrison.recall.$post({
      param: { colonyId },
    })
    answer((await res.json()) as { view: VillageView } | { error: ApiError })
  }

  async function expedition(tileId: string, army: Army, path?: string[]) {
    const res = await client.village.expeditions.$post({
      json: { tileId, units: capped(units, army), ...(path ? { path } : {}) },
    })
    if (answer((await res.json()) as { view: VillageView } | { error: ApiError })) {
      setDrawn(null)
      setDrawing(false)
    }
  }

  async function recallExpedition(expeditionId: string) {
    if (await recallMarch(expeditionId)) {
      setError(null)
      refresh()
    } else {
      setError('Cette armée ne peut plus être rappelée : elle est arrivée.')
    }
  }

  async function foundColony(tileId: string, withGold = false) {
    const res = await client.village.colonies.$post({
      json: { tileId, name: colonyName, ...(withGold ? { withGold } : {}) },
    })
    const body = (await res.json()) as { view: VillageView } | { error: ApiError }
    if (answer(body)) {
      setColonyName('')
      refreshMap()
    }
  }

  async function recall(tileId: string) {
    if (await recallGarrison(tileId)) {
      setError(null)
      refreshTerritory()
      refresh()
      // Le retour est distribué en arrière-plan : la vue est relue un instant plus tard.
      setTimeout(refresh, 1_500)
    } else {
      setError("Cette case n'est plus à vous.")
    }
  }

  /** Relit tout ce que change une nouvelle carte, le temps que la projection la rattrape. */
  async function reloadWorld() {
    setSelected(null)
    await Promise.all([refresh(), refreshMap(), refreshTerritory()])
    for (const delay of [1_500, 4_000, 7_000]) setTimeout(refreshMap, delay)
  }

  /** Rejoint la partie en cours : le village reçoit sa case sur la carte. */
  async function join() {
    setJoining(true)
    const res = await client.village.join.$post()
    const body = (await res.json()) as { view: VillageView } | { error: ApiError }
    setJoining(false)
    if (answer(body)) await reloadWorld()
  }

  /** Envoie un colon fonder une colonie sur la case, avec l'escorte choisie. */
  async function sendSettler(tileId: string, army: Army, path?: string[], withGold = false) {
    const res = await client.village.settlers.$post({
      json: {
        tileId,
        name: colonyName,
        units: capped(units, army),
        ...(path ? { path } : {}),
        ...(withGold ? { withGold } : {}),
      },
    })
    if (answer((await res.json()) as { view: VillageView } | { error: ApiError })) {
      setColonyName('')
      setSettling(false)
      setDrawn(null)
      setDrawing(false)
    }
  }

  const title = (
    <div className="screen-head war-head">
      <div>
        <span className="eyebrow">Conquête du royaume</span>
        <h1>
          <Entity kind="war" /> Carte
        </h1>
      </div>
      <span className="row">
        <span className="badge">
          <Icon name="flag" /> {mine.length} case{mine.length > 1 ? 's' : ''} tenue
          {mine.length > 1 ? 's' : ''}
        </span>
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
  const sending = capped(units, army)
  const sent = headcount(sending)
  const sappers = sending.sapper ?? 0
  // Flotte : des navires qui portent toutes les troupes (le colon compris) franchissent l'eau.
  const afloat = isAfloat(settling ? { ...sending, settler: 1 } : sending)

  /**
   * Chemin de l'expédition vers une case : celui que le joueur trace, ou, à défaut, le plus
   * court depuis le village ou la colonie qui a la case à portée.
   */
  /** Vos terres : un chemin tracé y circule sans que ses pas comptent. */
  const ownTiles = new Set(tiles.filter((tile) => tile.ownerId === userId).map((t) => t.tileId))

  function routeFor(at: Hex) {
    if (drawn) {
      const path = drawn.map(hexOf).filter((h): h is Hex => h !== null)
      const first = path[0]
      // Même règle que le serveur : les pas sur vos terres ne comptent pas dans la longueur.
      const far = raidTarget || settling
      const origin =
        first &&
        settlements.find(
          (place) =>
            hexDistance(place.hex, first) === 1 &&
            isValidPath(
              place.hex,
              path,
              sappers,
              far ? MAX_RAID_MARCH : Math.min(MAX_MARCH, place.range * 2),
              seed,
              afloat,
              (id) => ownTiles.has(id),
            ),
        )
      return origin ? { origin: origin.hex, path, drawn: true } : null
    }
    return shortestRoute(at)
  }

  /**
   * Plus court chemin vers une case, depuis le village ou la colonie qui l'a à portée. Un raid
   * contre un village rival n'a pas de portée : il traverse la carte s'il le faut.
   */
  function shortestRoute(at: Hex) {
    let best: { origin: Hex; path: Hex[]; drawn: boolean } | null = null
    for (const place of settlements) {
      // Un raid, ou un colon, n'a pas de portée : il traverse la carte s'il le faut.
      const far = raidTarget || settling
      if (!far && hexDistance(place.hex, at) > place.range) continue
      const path = shortestPath(
        place.hex,
        at,
        (h) => canEnter(h, sappers, seed, afloat),
        far ? MAX_RAID_MARCH : Math.min(MAX_MARCH, place.range * 2),
      )
      if (path && (!best || path.length < best.path.length)) {
        best = { origin: place.hex, path, drawn: false }
      }
    }
    return best
  }
  const target = selected ? hexOf(selected) : null
  const route =
    target && (drawing || raidTarget || isClaimable(target, seed)) ? routeFor(target) : null

  /** Cases du chemin où l'armée devra combattre, avant d'atteindre la case visée. */
  const fights = (route?.path.slice(0, -1) ?? []).flatMap((step) => {
    const id = tileIdOf(step)
    const held = tiles.find((tile) => tile.tileId === id && tile.ownerId !== userId)
    if (held) return [`${id} (${held.ownerName})`]
    const village = villages.find((v) => !v.me && v.x === step.x && v.y === step.y)
    const colony = colonies.find((c) => !c.me && c.tileId === id)
    if (village || colony)
      return [`${id} (${village?.name ?? colony?.name}) : l'armée y fera demi-tour`]
    return []
  })
  const home = homeAt

  const errorLine = (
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
  )

  /** Outils du chemin : longueur, combats prévus, tracé automatique ou à la main. */
  function routeTools(at: Hex) {
    const lacksSappers =
      terrainOf(at, seed) === 'mountain' && sappers < (SAPPERS_REQUIRED.mountain ?? 0)
    return (
      <div className="route">
        <span>
          {drawing && (!drawn || drawn.length === 0)
            ? 'Cliquez les cases une à une, depuis une case voisine de votre village ou d’une colonie.'
            : route
              ? `Chemin : ${route.path.length} case${route.path.length > 1 ? 's' : ''} ${route.drawn ? '(tracé)' : '(le plus court)'}`
              : lacksSappers
                ? 'Il faut au moins 2 sapeurs dans l’armée pour atteindre la montagne.'
                : drawn && drawn.length > 0
                  ? 'Tracé impossible : il doit partir d’une case voisine de votre village, d’une colonie ou d’une terre unifiée, avancer de case en case, éviter l’eau (sans flotte) et la montagne (sans sapeurs), et compter au plus deux fois la portée de son départ hors de vos terres.'
                  : 'Aucun chemin praticable jusqu’ici.'}
        </span>
        {fights.length > 0 && (
          <span className="afford" data-state="missing">
            <span>Combat en chemin : {fights.join(' · ')}</span>
          </span>
        )}
        <span className="row">
          <button
            type="button"
            className="ghost"
            onClick={() => {
              // Tracé automatique : le plus court chemin vers la case choisie, que le joueur
              // peut ensuite compléter ou retoucher case par case.
              const auto = target ? shortestRoute(target) : null
              if (!auto) {
                setError(
                  lacksSappers
                    ? 'Il faut au moins 2 sapeurs dans l’armée pour atteindre la montagne.'
                    : 'Aucun chemin praticable jusqu’à cette case.',
                )
                return
              }
              setError(null)
              setDrawn(auto.path.map(tileIdOf))
              setDrawing(false)
            }}
          >
            <Icon name="star" /> Tracé automatique
          </button>
          {drawing ? (
            <>
              <button type="button" className="ghost" onClick={() => setDrawing(false)}>
                Terminer le tracé
              </button>
              <button type="button" className="ghost" onClick={() => setDrawn([])}>
                Effacer
              </button>
            </>
          ) : (
            <button
              type="button"
              className="ghost"
              onClick={() => {
                // Un chemin déjà tracé se prolonge ; sinon, le tracé part du village.
                setDrawing(true)
                setDrawn(drawn ?? [])
              }}
            >
              <Icon name="map" />{' '}
              {drawn && drawn.length > 0 ? 'Modifier le chemin' : 'Tracer le chemin'}
            </button>
          )}
        </span>
      </div>
    )
  }

  /** Panneau d'un village rival : préparation d'un raid. */
  /** Ce qu'un joueur fait d'une unification : sa vue, la carte et les terres sont relues. */
  function unified() {
    refresh()
    refreshMap()
    refreshTerritory()
  }

  /** Panneau d'un bourg rival : il se pille comme un village, derrière son propre rempart. */
  function boroughPanel(target: MapColony, part: 'head' | 'attack') {
    const lord = villages.find((v) => v.playerId === target.playerId)
    const travel =
      sent > 0 && route ? 2 * marchStepMs(sending, route.path.length) * route.path.length : null
    const at = hexOf(target.tileId) as Hex
    const head = (
      <>
        <span className="eyebrow">Bourg rival</span>
        <h2>
          <Icon name="castle" /> {target.name}
        </h2>
        <p className="muted">
          Bourg de {lord?.name ?? 'un seigneur'}
          {lord && titleOf(lord.rank) ? ` (${titleOf(lord.rank)})` : ''} · à {hexDistance(home, at)}{' '}
          cases.
        </p>
        <p className="muted">
          <b>Piller</b> : l'armée de son seigneur le défend, derrière son rempart. <b>Conquérir</b>{' '}
          : seule sa garnison le défend, mais deux fois plus fort, derrière un rempart qui compte
          double. Le bourg et ses terres deviennent les vôtres, ses bâtiments sont rasés, et vos
          survivants y restent en garnison.
        </p>
      </>
    )
    if (part === 'head') return head
    return (
      <>
        <ArmyPicker army={army} units={units} onChange={setUnits} />
        <dl className="stats">
          <div>
            <dt>Attaque</dt>
            <dd>{attackOf(sending)}</dd>
          </div>
          <div>
            <dt>Charge</dt>
            <dd>{carryOf(sending)}</dd>
          </div>
          <div>
            <dt>Trajet</dt>
            <dd>{travel === null ? '—' : duration(travel)}</dd>
          </div>
        </dl>
        {routeTools(at)}
        <motion.button
          type="button"
          className="attack"
          disabled={sent === 0 || !route || drawing}
          whileTap={sent > 0 ? { scale: 0.95 } : undefined}
          onClick={() =>
            launch(
              target.playerId,
              army,
              route?.drawn ? route.path.map(tileIdOf) : undefined,
              target.tileId,
            )
          }
        >
          <Icon name="swords" /> Piller ce bourg
        </motion.button>
        <motion.button
          type="button"
          className="attack"
          disabled={sent === 0 || !route || drawing}
          whileTap={sent > 0 ? { scale: 0.95 } : undefined}
          onClick={() =>
            launch(
              target.playerId,
              army,
              route?.drawn ? route.path.map(tileIdOf) : undefined,
              target.tileId,
              true,
            )
          }
        >
          <Icon name="crown" /> Conquérir ce bourg
        </motion.button>
      </>
    )
  }

  function villagePanel(target: MapVillage, part: 'head' | 'attack') {
    const travel =
      sent > 0 && route ? 2 * marchStepMs(sending, route.path.length) * route.path.length : null
    const title = titleOf(target.rank)
    const head = (
      <>
        <span className="eyebrow">Village rival</span>
        <h2>
          <span
            className="crest"
            aria-hidden="true"
            style={{ '--banner': BANNER_COLORS[target.banner] } as CSSProperties}
          >
            <Icon name={EMBLEMS[target.emblem]} />
          </span>{' '}
          {target.name}
        </h2>
        {title && (
          <span className="title-chip">
            <Icon name="crown" /> {title}
          </span>
        )}
        <p className="muted">
          {target.online ? 'Seigneur connecté' : 'Seigneur absent'} · {target.levels} niveaux de
          bâtiments · à {hexDistance(home, target)} cases
        </p>
        {view?.lifestyle === 'intrigue' && <Spies targetId={target.playerId} />}
      </>
    )
    if (part === 'head') return head
    return (
      <>
        <ArmyPicker army={army} units={units} onChange={setUnits} />
        <dl className="stats">
          <div>
            <dt>Attaque</dt>
            <dd>{attackOf(sending)}</dd>
          </div>
          <div>
            <dt>Charge</dt>
            <dd>{carryOf(sending)}</dd>
          </div>
          <div>
            <dt>Trajet</dt>
            <dd>{travel === null ? '—' : duration(travel)}</dd>
          </div>
        </dl>
        {routeTools(target)}
        <motion.button
          type="button"
          className="attack"
          disabled={sent === 0 || !route || drawing}
          whileTap={sent > 0 ? { scale: 0.95 } : undefined}
          onClick={() =>
            launch(target.playerId, army, route?.drawn ? route.path.map(tileIdOf) : undefined)
          }
        >
          <Icon name="swords" /> Piller ce village
        </motion.button>
        <p className="muted">
          <b>Conquérir</b> : toute l'armée du seigneur défend, derrière une milice et un rempart qui
          comptent {VILLAGE_CONQUEST_FORTIFICATION} fois ; rien n'est pillé. Vainqueur, vous prenez
          les terres du territoire de sa capitale (6 cases autour), qui devient votre bourg, gardé
          par vos survivants, et son armée est anéantie. Il garde ses bourgs, ses autres terres, ses
          bâtiments et ses ressources, et replace son village ailleurs.
        </p>
        <motion.button
          type="button"
          className="attack"
          disabled={sent === 0 || !route || drawing}
          whileTap={sent > 0 ? { scale: 0.95 } : undefined}
          onClick={() => {
            const sure = window.confirm(
              `Lancer la conquête de ${target.name} ? Rien ne sera pillé : seule la victoire ` +
                'compte, et vos survivants resteront en garnison dans le village conquis.',
            )
            if (sure) {
              launch(
                target.playerId,
                army,
                route?.drawn ? route.path.map(tileIdOf) : undefined,
                undefined,
                true,
              )
            }
          }}
        >
          <Icon name="crown" /> Conquérir ce village
        </motion.button>
      </>
    )
  }

  /** Panneau d'une case : terrain, rendement, seigneur et expédition. */
  function tilePanel(tileId: string, at: Hex) {
    // Bourg du joueur : sa garnison se renforce ou se rappelle ici.
    const ownBorough = colonyHere?.me
      ? view?.colonies.find((c) => c.tileId === tileId && c.borough)
      : undefined
    const terrain = terrainOf(at, seed)
    const claimable = isClaimable(at, seed)
    const origin = expeditionOrigin(settlements, at)
    const distance = Math.min(...settlements.map((place) => hexDistance(place.hex, at)))
    // Cœur protégé de la capitale d'un autre seigneur : aucune expédition ne s'y établit.
    const core = villages.find(
      (v) => !v.me && hexDistance(v, at) <= CORE_RADIUS && hexDistance(v, at) > 0,
    )
    const inRange = origin !== null && !colonyHere && !core
    const yields = Object.entries(yieldOf(at, seed))
    const isMine = owned?.ownerId === userId
    const travel =
      sent > 0 && route ? marchStepMs(sending, route.path.length) * route.path.length : null
    const routeBlock = routeTools(at)
    const colonyCost = view?.nextColonyCost ?? null
    // Règles des ères : les colonies s'ouvrent avec le titre de vicomte.
    const colonyLocked = view?.civ != null && (view?.rank ?? 0) < COLONY_RANK
    const stock = view ? stockAt(view, now) : null
    // L'or peut compléter les ressources qui manquent à la colonie : l'or ajouté, s'il suffit.
    const topUp = stock && colonyCost ? topUpWithGold(stock, colonyCost) : null
    const goldTopUp =
      stock && topUp && topUp.gold > 0 && canAfford(stock, topUp.cost) ? topUp.gold : null
    const [actionIcon, action] = !owned
      ? ['flag', 'Revendiquer la case']
      : isMine
        ? ['shield', 'Renforcer la garnison']
        : ['swords', 'Assaillir la case']
    return (
      <>
        <span className="eyebrow">Case {tileId}</span>
        <h2>
          <Icon name={TERRAIN_ICONS[terrain]} /> {TERRAIN_LABELS[terrain]}
        </h2>
        <div className="costs">
          {yields.length > 0 ? (
            yields.map(([r, n]) => (
              <span key={r} className="cost">
                <Entity kind={r} /> +{n}/min
              </span>
            ))
          ) : (
            <span className="muted">
              {claimable ? 'Aucune ressource' : 'Impraticable : aucune armée ne peut s’y établir'}
            </span>
          )}
        </div>
        <p className="muted">
          À {distance} case{distance > 1 ? 's' : ''} de{' '}
          {settlements.length > 1 ? 'votre village ou de vos colonies' : 'votre village'}
          {claimable &&
            !origin &&
            ` · hors de portée (${EXPEDITION_RANGE} cases du village, ${COLONY_RANGE} d'une colonie, ${UNIFIED_REACH} d'une terre unifiée)`}
        </p>
        {view?.civ && stock && (
          <TileWorks
            view={view}
            stock={stock}
            tileId={tileId}
            onReply={(reply) => answer(reply as never)}
          />
        )}
        {core && (
          <p className="muted">
            <Icon name="shield" /> Cœur protégé de {core.name} : aucune expédition ne s'y établit.
          </p>
        )}
        {colonyHere && (
          <p className="tile-owner">
            <Icon name={colonyHere.borough ? 'castle' : 'houses'} />{' '}
            {colonyHere.borough ? 'Bourg' : 'Colonie'} {colonyHere.name}
            {colonyHere.me
              ? ''
              : ` · ${villages.find((v) => v.playerId === colonyHere.playerId)?.name ?? ''}`}
          </p>
        )}
        {ownBorough && (
          <div className="unify">
            <h3>
              <Icon name="shield" /> Garnison du bourg
            </h3>
            <p className="muted">
              Seule la garnison défend le bourg contre une conquête, deux fois plus fort et derrière
              un rempart qui compte double. Les renforts marchent depuis votre village.
            </p>
            <div className="costs">
              {headcount(ownBorough.garrison) === 0 ? (
                <span className="muted">Aucune troupe en garnison.</span>
              ) : (
                UNITS.filter((u) => (ownBorough.garrison[u] ?? 0) > 0).map((u) => (
                  <span key={u} className="cost">
                    <Entity kind={u} /> {ownBorough.garrison[u]}
                  </span>
                ))
              )}
            </div>
            <ArmyPicker army={army} units={units} onChange={setUnits} />
            <div className="row">
              <button
                type="button"
                disabled={sent === 0}
                onClick={() => reinforce(ownBorough.colonyId, army)}
              >
                <Icon name="shield" /> Envoyer en garnison
              </button>
              {headcount(ownBorough.garrison) > 0 && (
                <button
                  type="button"
                  className="ghost"
                  onClick={() => recallBoroughGarrison(ownBorough.colonyId)}
                >
                  ↩ Rappeler la garnison
                </button>
              )}
            </div>
          </div>
        )}
        {colonyHere?.me && (
          <Unification
            site={colonyHere.tileId}
            position={territory?.position}
            onUnified={unified}
            onMissing={setMissing}
          />
        )}
        {owned && colonyHere ? null : owned ? (
          <p className="tile-owner">
            <i style={{ background: bannerOf(owned.ownerId) }} />
            {isMine ? 'Votre terre' : `Tenue par ${owned.ownerName}`}
            {owned.unified ? ' · unifiée, acquise pour de bon' : ` · garnison de ${owned.garrison}`}
          </p>
        ) : (
          claimable && <p className="tile-owner">Terre libre</p>
        )}
        {detail?.units && (
          <div className="costs">
            {!isMine && (
              <span className="muted">
                <Icon name="key" /> Vos espions :
              </span>
            )}
            {Object.entries(detail.units).map(([u, n]) => (
              <span key={u} className="cost">
                <Entity kind={u} /> {n}
              </span>
            ))}
          </div>
        )}
        {drawing && !(claimable && inRange) && (
          <>
            <p className="muted">Case hors de portée : choisissez une autre case visée.</p>
            {routeBlock}
          </>
        )}
        {claimable && inRange && !owned?.unified && !settling && (
          <>
            <ArmyPicker army={army} units={units} onChange={setUnits} />
            <dl className="stats">
              <div>
                <dt>Attaque</dt>
                <dd>{attackOf(sending)}</dd>
              </div>
              <div>
                <dt>Défense</dt>
                <dd>{defenseOf(sending, 0) - defenseOf(NO_UNITS, 0)}</dd>
              </div>
              <div>
                <dt>Trajet</dt>
                <dd>{travel === null ? '—' : duration(travel)}</dd>
              </div>
            </dl>
            {routeBlock}
            <motion.button
              type="button"
              className={owned && !isMine ? 'attack' : undefined}
              disabled={sent === 0 || !route || drawing}
              whileTap={sent > 0 ? { scale: 0.95 } : undefined}
              onClick={() =>
                expedition(tileId, army, route?.drawn ? route.path.map(tileIdOf) : undefined)
              }
            >
              <Icon name={actionIcon} /> {action}
            </motion.button>
          </>
        )}
        {claimable && terrain === 'water' && (
          <p className="muted">
            <Entity kind="warship" /> La mer se tient en flotte : seuls des navires, qui portent
            toutes les troupes (20 par transport, 5 par navire de guerre), l'atteignent. Sur l'eau,
            seuls les navires combattent.
          </p>
        )}
        {claimable &&
          terrain !== 'water' &&
          !colonyHere &&
          !(owned && !isMine) &&
          army.settler > 0 && (
            <div className="found-colony">
              <h3>
                <Entity kind="settler" /> Envoyer un colon
              </h3>
              <p className="muted">
                Le colon fonde une colonie aussi loin qu'il le faut, à plus de {SETTLE_CLEARANCE}{' '}
                cases des lieux et des terres des autres seigneurs. Son escorte en devient la
                garnison. S'il trouve la route barrée ou un voisin trop proche, il rentre, et le
                coût de la colonie est rendu.
              </p>
              {colonyLocked && (
                <p className="afford" data-state="missing">
                  <span>
                    <Icon name="crown" /> Les colonies s’ouvrent au titre de vicomte : unifiez une
                    seconde fois le territoire de votre village.
                  </span>
                </p>
              )}
              {neighbourOf(at) && (
                <p className="afford" data-state="missing">
                  <span>
                    Trop près des terres de {neighbourOf(at)} : le colon ne pourrait pas s'y
                    installer.
                  </span>
                </p>
              )}
              {!settling ? (
                <button
                  type="button"
                  disabled={!!neighbourOf(at) || colonyLocked}
                  onClick={() => {
                    setError(null)
                    setSettling(true)
                    setDrawn(null)
                    setDrawing(false)
                  }}
                >
                  <Icon name="houses" /> Préparer le départ
                </button>
              ) : (
                <>
                  <p className="muted">Escorte, qui restera en garnison (facultative) :</p>
                  <ArmyPicker army={army} units={units} onChange={setUnits} />
                  {colonyCost && (
                    <div className="cost-block">
                      <Cost cost={colonyCost} stock={stock} />
                      <Affordability cost={colonyCost} stock={stock} rates={view?.ratesPerMinute} />
                    </div>
                  )}
                  <dl className="stats">
                    <div>
                      <dt>Escorte</dt>
                      <dd>{sent}</dd>
                    </div>
                    <div>
                      <dt>Trajet</dt>
                      <dd>
                        {route
                          ? duration(
                              marchStepMs({ ...sending, settler: 1 }, route.path.length) *
                                route.path.length,
                            )
                          : '—'}
                      </dd>
                    </div>
                  </dl>
                  {routeBlock}
                  <div className="row">
                    <input
                      aria-label="Nom de la colonie"
                      placeholder="Nom de la colonie"
                      value={colonyName}
                      minLength={2}
                      maxLength={30}
                      onChange={(e) => setColonyName(e.target.value)}
                    />
                    <button
                      type="button"
                      disabled={
                        colonyName.trim().length < 2 ||
                        !route ||
                        drawing ||
                        !stock ||
                        !canAfford(stock, colonyCost)
                      }
                      onClick={() =>
                        sendSettler(
                          tileId,
                          army,
                          route?.drawn ? route.path.map(tileIdOf) : undefined,
                        )
                      }
                    >
                      Fonder
                    </button>
                  </div>
                  {goldTopUp !== null && (
                    <button
                      type="button"
                      disabled={colonyName.trim().length < 2 || !route || drawing}
                      onClick={() =>
                        sendSettler(
                          tileId,
                          army,
                          route?.drawn ? route.path.map(tileIdOf) : undefined,
                          true,
                        )
                      }
                    >
                      <Entity kind="gold" /> Compléter avec {compact(goldTopUp)} or et fonder
                    </button>
                  )}
                  <button type="button" className="ghost" onClick={() => setSettling(false)}>
                    Annuler
                  </button>
                </>
              )}
            </div>
          )}
        {isMine && !colonyHere && (
          <div className="found-colony">
            <h3>
              <Icon name="houses" /> Fonder une colonie
            </h3>
            <p className="muted">
              Ses bâtiments produisent en plus du village, jusqu'à la moitié de leur niveau au
              village principal, et ses expéditions portent à {COLONY_RANGE} cases.
            </p>
            {colonyLocked ? (
              <p className="afford" data-state="missing">
                <span>
                  <Icon name="crown" /> Les colonies s’ouvrent au titre de vicomte : unifiez une
                  seconde fois le territoire de votre village.
                </span>
              </p>
            ) : colonyCost ? (
              <>
                <div className="cost-block">
                  <Cost cost={colonyCost} stock={stock} />
                  <Affordability cost={colonyCost} stock={stock} rates={view?.ratesPerMinute} />
                </div>
                <div className="row">
                  <input
                    aria-label="Nom de la colonie"
                    placeholder="Nom de la colonie"
                    value={colonyName}
                    minLength={2}
                    maxLength={30}
                    onChange={(e) => setColonyName(e.target.value)}
                  />
                  <button
                    type="button"
                    disabled={
                      colonyName.trim().length < 2 || !stock || !canAfford(stock, colonyCost)
                    }
                    onClick={() => foundColony(tileId)}
                  >
                    Fonder
                  </button>
                </div>
                {goldTopUp !== null && (
                  <button
                    type="button"
                    disabled={colonyName.trim().length < 2}
                    onClick={() => foundColony(tileId, true)}
                  >
                    <Entity kind="gold" /> Compléter avec {compact(goldTopUp)} or et fonder
                  </button>
                )}
              </>
            ) : null}
          </div>
        )}
        {isMine && !owned?.unified && (
          <button type="button" className="ghost" onClick={() => recall(tileId)}>
            ↩ Rappeler la garnison
          </button>
        )}
      </>
    )
  }

  /**
   * Seigneur dont un lieu ou une terre est trop proche de la case pour qu'un colon s'y
   * installe ; null si la voie est libre.
   */
  function neighbourOf(at: Hex): string | null {
    const near = (hex: Hex | null) => !!hex && hexDistance(hex, at) <= SETTLE_CLEARANCE
    const village = villages.find((v) => !v.me && near(v))
    if (village) return village.name
    const colony = colonies.find((c) => !c.me && near(hexOf(c.tileId)))
    if (colony) return villages.find((v) => v.playerId === colony.playerId)?.name ?? colony.name
    const tile = tiles.find((t) => t.ownerId !== userId && near(hexOf(t.tileId)))
    return tile ? tile.ownerName : null
  }

  function bannerOf(playerId: string) {
    const owner = villages.find((v) => v.playerId === playerId)
    return owner ? BANNER_COLORS[owner.banner] : '#777'
  }

  // Contenu du volet : la case, le village ou le bourg choisi, sinon le menu ouvert.
  // Fiche de ce qui est choisi sur la carte : une ville, un de vos lieux, ou une case. Chaque
  // fiche a ses onglets, comme dans un jeu de stratégie.
  const stockNow = stockAt(view, now)
  const reply = (body: unknown) => answer(body as { view: VillageView } | { error: ApiError })
  const myColony = colonyHere?.me
    ? view.colonies.find((c) => c.tileId === colonyHere.tileId)
    : undefined
  const fiche: { tabs: [string, string][]; body: ReactNode } | null = !selected
    ? null
    : village && !village.me
      ? {
          tabs: [
            ['main', 'Seigneur'],
            ['attack', 'Attaque'],
          ],
          body:
            ficheTab === 'attack' ? (
              villagePanel(village, 'attack')
            ) : (
              <>
                {villagePanel(village, 'head')}
                <LordDiplomacy seatId={village.playerId} />
              </>
            ),
        }
      : boroughTarget
        ? {
            tabs: [
              ['main', 'Seigneur'],
              ['attack', 'Attaque'],
            ],
            body:
              ficheTab === 'attack' ? (
                boroughPanel(boroughTarget, 'attack')
              ) : (
                <>
                  {boroughPanel(boroughTarget, 'head')}
                  <LordDiplomacy seatId={boroughTarget.playerId} />
                </>
              ),
          }
        : village?.me
          ? {
              tabs: [
                ['main', 'Seigneurie'],
                ...(view.civ ? ([['works', 'Bâtiments']] as [string, string][]) : []),
              ],
              body:
                ficheTab === 'works' ? (
                  <>
                    <span className="eyebrow">Votre capitale</span>
                    <h2>{village.name}</h2>
                    <SiteWorks view={view} stock={stockNow} site={tileIdOf(home)} onReply={reply} />
                    <p className="fiche-links">
                      <Link href="/village">Tous les bâtiments</Link>
                      <Link href="/village#caserne">Caserne</Link>
                      <Link href="/court">La Cour</Link>
                    </p>
                  </>
                ) : (
                  <>
                    <span className="eyebrow">Votre village</span>
                    <h2>{village.name}</h2>
                    {titleOf(view.rank) && (
                      <span className="title-chip">
                        <Icon name="crown" /> {titleOf(view.rank)}
                      </span>
                    )}
                    <Unification
                      site={tileIdOf(home)}
                      position={territory?.position}
                      onUnified={unified}
                      onMissing={setMissing}
                    />
                    <Decisions
                      view={view}
                      now={now}
                      position={territory?.position}
                      onView={setView}
                      onDone={unified}
                    />
                    <p className="muted">
                      Les cases éclaircies sont à portée d'expédition : {EXPEDITION_RANGE} cases
                      autour du village, {COLONY_RANGE} autour de chaque colonie et {UNIFIED_REACH}{' '}
                      autour des terres unifiées.
                    </p>
                  </>
                ),
            }
          : myColony && hex
            ? {
                tabs: [
                  ['main', myColony.borough ? 'Bourg' : 'Colonie'],
                  ...(view.civ ? ([['works', 'Bâtiments']] as [string, string][]) : []),
                  ...(myColony.borough && view.feudal
                    ? ([['governor', 'Gouverneur']] as [string, string][])
                    : []),
                ],
                body:
                  ficheTab === 'works' ? (
                    <>
                      <span className="eyebrow">
                        {myColony.borough ? 'Votre bourg' : 'Votre colonie'}
                      </span>
                      <h2>{myColony.name}</h2>
                      <SiteWorks
                        view={view}
                        stock={stockNow}
                        site={myColony.tileId}
                        onReply={reply}
                      />
                    </>
                  ) : ficheTab === 'governor' ? (
                    <>
                      <span className="eyebrow">Gouverneur</span>
                      <h2>{myColony.name}</h2>
                      <GovernorPanel view={view} colonyId={myColony.colonyId} onView={setView} />
                    </>
                  ) : (
                    tilePanel(selected, hex)
                  ),
              }
            : hex
              ? { tabs: [], body: tilePanel(selected, hex) }
              : null
  const ficheTabs =
    fiche && fiche.tabs.length > 1 ? (
      <div className="fiche-tabs" role="tablist" aria-label="Onglets de la fiche">
        {fiche.tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={ficheTab === id}
            onClick={() => setFicheTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
    ) : null
  const tileContent = fiche ? fiche.body : null
  const menuContent =
    menu === 'army' ? (
      <>
        <span className="eyebrow">Votre armée</span>
        <div className="costs" style={{ margin: '10px 0 14px' }}>
          {UNITS.filter((unit) => army[unit] > 0).map((unit) => (
            <span key={unit} className="cost">
              <Entity kind={unit} /> {army[unit]}
            </span>
          ))}
        </div>
        <p className="muted">
          Choisissez une case pour y envoyer une expédition : chaque terre tenue ajoute sa
          production à celle de votre village. Choisissez un village rival pour le piller.
        </p>
        {army.settler > 0 && (
          <p className="muted">
            <Entity kind="settler" />{' '}
            {army.settler > 1 ? `${army.settler} colons attendent` : 'Un colon attend'} : choisissez
            une case lointaine, à l'écart des autres seigneurs, pour y fonder une colonie.
          </p>
        )}
        {headcount(army) === 0 && (
          <p className="muted">
            Entraînez des unités à la <Link href="/village#caserne">caserne</Link> de votre village.
          </p>
        )}
      </>
    ) : menu === 'marches' ? (
      <>
        <span className="eyebrow">Armées en marche</span>
        {view.campaigns.length === 0 && view.expeditions.length === 0 && (
          <p className="muted">Aucune armée en campagne.</p>
        )}
        <ul className="offers">
          <AnimatePresence initial={false}>
            {view.expeditions.map((expedition) => {
              const left = expedition.arrivesAt - now
              const progress = Math.max(
                0,
                Math.min(1, (now - expedition.at) / (expedition.arrivesAt - expedition.at)),
              )
              const at = hexOf(expedition.tileId)
              return (
                <motion.li
                  key={expedition.expeditionId}
                  className="job"
                  layout
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 12 }}
                  transition={SPRING}
                >
                  <span>
                    <Icon
                      name={expedition.settle ? 'houses' : expedition.garrison ? 'shield' : 'flag'}
                    />{' '}
                    <b>
                      {expedition.settle
                        ? `Colon · ${expedition.settle.name}`
                        : expedition.garrison
                          ? `Renfort · ${view.colonies.find((c) => c.tileId === expedition.tileId)?.name ?? 'bourg'}`
                          : `${at ? TERRAIN_LABELS[terrainOf(at, seed)] : 'Case'} ${expedition.tileId}`}
                    </b>{' '}
                    {UNITS.filter((u) => (expedition.units[u] ?? 0) > 0).map((u) => (
                      <span key={u} className="cost">
                        <Entity kind={u} /> {expedition.units[u]}
                      </span>
                    ))}
                  </span>
                  <span className="muted">
                    {expedition.recalledAt !== undefined
                      ? `Rappelée · retour dans ${duration(Math.max(0, (expedition.returnsAt ?? now) - now))}`
                      : left > 0
                        ? `Arrivée dans ${duration(left)}`
                        : 'Installation en cours...'}
                  </span>
                  {expedition.recalledAt === undefined && left > 0 && (
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => recallExpedition(expedition.expeditionId)}
                    >
                      Rappeler
                    </button>
                  )}
                  <span className="progress" data-status="forging">
                    <motion.span
                      animate={{ scaleX: progress }}
                      transition={{ duration: 0.25, ease: 'linear' }}
                    />
                  </span>
                </motion.li>
              )
            })}
            {view.campaigns.map((campaign) => {
              const march = marchOf(campaign, home, positionOf(campaign.targetId), now)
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
                    {march.outbound ? '→' : '←'}{' '}
                    <b>
                      {campaign.conquest ? 'Conquête de ' : ''}
                      {campaign.targetName}
                    </b>{' '}
                    {UNITS.filter((u) => (campaign.units[u] ?? 0) > 0).map((u) => (
                      <span key={u} className="cost">
                        <Entity kind={u} /> {campaign.units[u]}
                      </span>
                    ))}
                  </span>
                  <span className="muted">
                    {campaign.recalledAt !== undefined
                      ? `Rappelé · retour dans ${duration(Math.max(0, left))}`
                      : left > 0
                        ? `${march.outbound ? 'Arrivée' : 'Retour'} dans ${duration(left)}`
                        : march.outbound
                          ? 'Bataille en cours...'
                          : 'Retour imminent...'}
                  </span>
                  {march.outbound && left > 0 && campaign.path && (
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => recallExpedition(campaign.raidId)}
                    >
                      Rappeler
                    </button>
                  )}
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
      </>
    ) : menu === 'reports' ? (
      <>
        <span className="eyebrow">Rapports de bataille</span>
        {view.reports.length === 0 && <p className="muted">Aucune bataille pour le moment.</p>}
        <ul className="reports">
          <AnimatePresence initial={false}>
            {view.reports.map((report) => (
              <Report key={`${report.raidId}-${report.role}`} report={report} seed={seed} />
            ))}
          </AnimatePresence>
        </ul>
      </>
    ) : null
  const drawer = tileContent ?? menuContent
  const marching = view.campaigns.length + view.expeditions.length

  return (
    <>
      {title}
      <div className="war-stage">
        <div className="war-map">
          <HexMap
            villages={villages}
            colonies={colonies}
            settlements={settlements}
            tiles={tiles}
            campaigns={view.campaigns}
            expeditions={view.expeditions}
            foreign={marchesAbroad}
            me={userId}
            now={now}
            seed={seed}
            route={route ? { origin: route.origin, path: route.path } : null}
            selected={selected}
            onSelect={choose}
            highlight={missing}
            buildings={mapBuildings}
            specials={view.civ !== null}
          />
          {/* Nouvelle carte : le village n'y est pas encore, le joueur choisit de la rejoindre. */}
          {unplaced && (
            <div className="join-overlay">
              <div className="join-card panel">
                {view.ousted ? (
                  <>
                    <span className="eyebrow">Village conquis</span>
                    <h2>
                      <Icon name="flame" /> Votre village est tombé
                    </h2>
                    <p className="muted">
                      Un seigneur rival a pris votre village et vos terres, et votre armée a péri.
                      Vos bâtiments, vos ressources et vos colonies vous restent : relevez votre
                      village sur un emplacement libre de la carte, à l'écart des autres seigneurs.
                    </p>
                  </>
                ) : (
                  <>
                    <span className="eyebrow">Nouvelle carte</span>
                    <h2>
                      <Icon name="map" /> Une nouvelle partie commence
                    </h2>
                    <p className="muted">
                      Votre village, ses bâtiments, ses ressources et son armée vous attendent.
                      Rejoignez la partie : il sera placé sur un emplacement libre, à l'écart des
                      autres seigneurs.
                    </p>
                  </>
                )}
                <motion.button
                  type="button"
                  className="join-button"
                  disabled={joining}
                  whileTap={{ scale: 0.95 }}
                  onClick={join}
                >
                  <Icon name="castle" /> {joining ? 'Placement…' : 'Rejoindre la partie en cours'}
                </motion.button>
                {errorLine}
              </div>
            </div>
          )}
        </div>

        {/* Panneau des menus, à droite de la carte : un menu, ou la case choisie. */}
        <aside className="panel war-side" aria-label="Panneau de la carte" data-folded={folded}>
          <div className="war-side-head">
            <nav className="war-menu" aria-label="Menus de la carte">
              <button
                type="button"
                className="war-fold"
                aria-label={folded ? 'Déplier le volet' : 'Replier le volet'}
                aria-expanded={!folded}
                onClick={() => setFolded(!folded)}
              >
                <span aria-hidden="true">{folded ? '▴' : '▾'}</span>
              </button>
              <button
                type="button"
                disabled={unplaced}
                aria-label="Mon village"
                aria-pressed={selected === tileIdOf(home)}
                onClick={() => choose(tileIdOf(home))}
              >
                <Icon name="castle" /> <span>Mon village</span>
              </button>
              <button
                type="button"
                aria-label="Armée"
                aria-pressed={!selected && menu === 'army'}
                onClick={() => openMenu('army')}
              >
                <Icon name="swords" /> <span>Armée</span>
                <b className="menu-count">{headcount(army)}</b>
              </button>
              <button
                type="button"
                aria-label="Marches"
                aria-pressed={!selected && menu === 'marches'}
                onClick={() => openMenu('marches')}
              >
                <Icon name="flag" /> <span>Marches</span>
                {marching > 0 && <b className="menu-count">{marching}</b>}
              </button>
              <button
                type="button"
                aria-label="Rapports"
                aria-pressed={!selected && menu === 'reports'}
                onClick={() => openMenu('reports')}
              >
                <Icon name="scales" /> <span>Rapports</span>
                {view.reports.length > 0 && <b className="menu-count">{view.reports.length}</b>}
              </button>
            </nav>
            {selected && !folded && (
              <button type="button" className="ghost war-back" onClick={close}>
                ← Fermer la fiche
              </button>
            )}
            {!folded && ficheTabs}
          </div>
          {!folded && (
            <AnimatePresence mode="wait">
              <motion.div
                key={selected ?? menu}
                className="war-content"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
              >
                {drawer}
                {errorLine}
              </motion.div>
            </AnimatePresence>
          )}
        </aside>
      </div>
    </>
  )
}

/** Titre du rapport d'une bataille de territoire. */
function tileTitle(report: RaidReport, won: boolean, seed: number) {
  const at = report.tileId ? hexOf(report.tileId) : null
  const tile = `${at ? TERRAIN_LABELS[terrainOf(at, seed)] : 'Case'} ${report.tileId}`
  if (report.role === 'defense') {
    return won
      ? `${tile} : la garnison a tenu face à ${report.opponentName}`
      : `${tile} perdue face à ${report.opponentName}`
  }
  if (report.settle) {
    return won
      ? `${tile} : le colon a fondé sa colonie`
      : `${tile} : un seigneur est trop proche, le colon rentre`
  }
  if (!report.opponentId) {
    return won ? `${tile} revendiquée` : `${tile} : un village barre la route, l'expédition rentre`
  }
  return won
    ? `${tile} conquise sur ${report.opponentName}`
    : `${tile} : assaut repoussé par ${report.opponentName}`
}

/** Rapport d'une bataille, à l'attaque ou en défense. */
function Report({ report, seed }: { report: RaidReport; seed: number }) {
  const won = report.outcome === 'victory'
  const title = report.tileId
    ? tileTitle(report, won, seed)
    : report.role === 'attack'
      ? `${won ? 'Victoire' : 'Défaite'} contre ${report.opponentName}`
      : report.conquest
        ? `${won ? 'Conquête repoussée' : 'Village conquis'} par ${report.opponentName}`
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
        <Icon
          name={
            report.tileId
              ? won
                ? 'flag'
                : 'white-flag'
              : report.role === 'attack'
                ? won
                  ? 'trophy'
                  : 'skull'
                : won
                  ? 'shield'
                  : 'flame'
          }
        />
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

/** Écran de la Cour (règles féodales) : prestige, piété, gouverneurs, conseil, événements. */
export function CourtScreen() {
  const { view, setView } = useVillage()
  if (view === undefined) return <h1>La Cour</h1>
  if (!view?.feudal) {
    return (
      <>
        <h1>La Cour</h1>
        <p className="muted">La Cour n’existe que dans les nouvelles parties.</p>
      </>
    )
  }
  return <CourtPanel view={view} onView={setView} />
}
