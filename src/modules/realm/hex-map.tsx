'use client'
import {
  type KeyboardEvent,
  memo,
  type PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { MapColony, MapVillage } from '@/modules/map/contracts'
import type { MarchView, OwnedTile } from '@/modules/territory/contracts'
import { type IconName, IconPaths } from '@/ui/icons'
import { motion } from '@/ui/motion'
import { look } from '@/ui/theme'
import {
  BANNER_COLORS,
  type Campaign,
  coordinatesOf,
  EMBLEMS,
  type Expedition,
  expeditionOrigin,
  type Hex,
  hexOf,
  isClaimable,
  mapSizeOf,
  type Settlement,
  SPECIAL_TEXTS,
  type Special,
  specialOf,
  TERRAINS,
  type Terrain,
  terrainOf,
  tileIdOf,
} from './contracts'

/** Largeur d'une case : les cases ont la pointe en haut, et un rayon de 1. */
const SQ3 = Math.sqrt(3)

/** Centre d'une case, les rangées impaires étant décalées d'une demi-case vers la droite. */
export const hexCenter = ({ x, y }: Hex) => ({ x: SQ3 * (x + (y & 1) / 2), y: 1.5 * y })

/** Case sous un point du dessin. */
function hexAt(px: number, py: number, size: number): Hex | null {
  // Coordonnées axiales fractionnaires, arrondies en coordonnées cubiques.
  const q = (SQ3 / 3) * px - py / 3
  const r = (2 / 3) * py
  let rq = Math.round(q)
  let rr = Math.round(r)
  const rs = Math.round(-q - r)
  const dq = Math.abs(rq - q)
  const dr = Math.abs(rr - r)
  const ds = Math.abs(rs + q + r)
  if (dq > dr && dq > ds) rq = -rr - rs
  else if (dr > ds) rr = -rq - rs
  const hex = { x: rq + (rr - (rr & 1)) / 2, y: rr }
  return hex.x >= 0 && hex.y >= 0 && hex.x < size && hex.y < size ? hex : null
}

/** Sommets d'une case de rayon 1, centrée sur l'origine. */
const HEX_POINTS = Array.from({ length: 6 }, (_, i) => {
  const angle = (Math.PI / 180) * (60 * i - 30)
  return `${(Math.cos(angle) * 0.98).toFixed(3)},${(Math.sin(angle) * 0.98).toFixed(3)}`
}).join(' ')

export const TERRAIN_COLORS: Record<Terrain, string> = {
  plains: '#d8cf8f',
  fields: '#ecd36a',
  forest: '#5f9a4c',
  hills: '#bf9f6c',
  goldvein: '#e0b440',
  ironvein: '#949aa6',
  ruins: '#bba88d',
  water: '#7fb4d8',
  mountain: '#8a7d70',
}

/** Nom affiché de chaque terrain. */
export const TERRAIN_LABELS: Record<Terrain, string> = {
  plains: 'Plaine',
  fields: 'Champs',
  forest: 'Forêt',
  hills: 'Collines',
  goldvein: "Filon d'or",
  ironvein: 'Filon de fer',
  ruins: 'Ruines',
  water: 'Eau',
  mountain: 'Montagne',
}

/** Icône de chaque terrain : chaque case en porte une, qu'elle produise ou non. */
export const TERRAIN_ICONS: Record<Terrain, IconName> = {
  plains: 'gi-plains',
  fields: 'gi-fields',
  forest: 'gi-forest',
  hills: 'gi-hills',
  goldvein: 'gi-goldvein',
  ironvein: 'gi-ironvein',
  ruins: 'gi-ruins',
  water: 'gi-water',
  mountain: 'gi-mountain',
}

/** Taille des icônes de terrain, en unités de la carte (une case mesure environ 2 unités). */
const TERRAIN_ICON_SIZE = 0.95

/** Icône du jeu centrée en (x, y), à la taille donnée, dans un dessin SVG de la carte. */
/** Icône de chaque ressource spéciale. */
export const SPECIAL_ICONS: Record<Special, IconName> = {
  horses: 'horse',
  copper: 'ore',
  saltpeter: 'flame',
  spices: 'leaf',
  wine: 'mug',
  silk: 'wisp',
  gems: 'nugget',
  fish: 'fish',
  crabs: 'crab',
  pearls: 'pearl',
  whales: 'whale',
}

function MapIcon({ name, x, y, size }: { name: string; x: number; y: number; size: number }) {
  return (
    <g transform={`translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})`}>
      <IconPaths name={name} />
    </g>
  )
}

/** Toutes les cases de la carte, calculées une seule fois. */
type MapHex = Hex & { id: string; terrain: Terrain; cx: number; cy: number }

const hexesBySeed = new Map<number, MapHex[]>()

/** Toutes les cases d'une carte, avec leur terrain, calculées une fois par graine. */
function hexesOf(seed: number): MapHex[] {
  let hexes = hexesBySeed.get(seed)
  if (!hexes) {
    // Une carte de continents est plus grande que les cartes d'avant.
    const size = mapSizeOf(seed)
    hexes = Array.from({ length: size * size }, (_, i) => {
      const hex = { x: i % size, y: Math.floor(i / size) }
      return { ...hex, id: tileIdOf(hex), terrain: terrainOf(hex, seed), ...center(hex) }
    })
    hexesBySeed.set(seed, hexes)
  }
  return hexes
}
function center(hex: Hex) {
  const c = hexCenter(hex)
  return { cx: c.x, cy: c.y }
}

/** Largeur et hauteur du dessin d'une carte de ce côté. */
const widthOf = (size: number) => SQ3 * (size + 0.5)
/** Proportions de la fenêtre de la carte, hauteur sur largeur, avant sa première mesure. */
const DEFAULT_RATIO = 0.72
const heightOf = (size: number) => 1.5 * (size - 1) + 2

/** Ressources spéciales de la carte (règles des ères) : un petit sceau violet sur leur case. */
const SpecialsLayer = memo(function SpecialsLayer({
  hexes,
  seed,
}: {
  hexes: MapHex[]
  seed: number
}) {
  const found = hexes.flatMap((hex) => {
    const special = specialOf(hex, seed)
    return special ? [{ hex, special }] : []
  })
  return (
    <g pointerEvents="none" color="#fff8e0">
      {found.map(({ hex, special }) => (
        <g key={hex.id}>
          <title>{SPECIAL_TEXTS[special].name}</title>
          <circle cx={hex.cx - 0.5} cy={hex.cy - 0.5} r={0.3} fill="#7a3fb0" />
          <MapIcon name={SPECIAL_ICONS[special]} x={hex.cx - 0.5} y={hex.cy - 0.5} size={0.4} />
        </g>
      ))}
    </g>
  )
})

/**
 * Relief de la carte : il ne change jamais, et n'est dessiné qu'une fois. Les symboles des
 * terrains et de leurs ressources restent visibles à tous les niveaux de zoom.
 */
const TerrainLayer = memo(function TerrainLayer({ hexes }: { hexes: MapHex[] }) {
  return (
    <g className="terrain-layer">
      {hexes.map((hex) => (
        <use
          key={hex.id}
          href="#hex"
          x={hex.cx}
          y={hex.cy}
          fill={TERRAIN_COLORS[hex.terrain]}
          stroke="#00000022"
          strokeWidth="0.05"
        />
      ))}
      <g color="#2b1d10" opacity="0.6" pointerEvents="none">
        {/* Chaque icône de terrain est dessinée une fois, puis reprise sur chaque case. */}
        <defs>
          {TERRAINS.map((terrain) => (
            <symbol key={terrain} id={`terrain-${terrain}`} viewBox="0 0 24 24">
              <IconPaths name={TERRAIN_ICONS[terrain]} />
            </symbol>
          ))}
        </defs>
        {hexes.map((hex) => (
          <use
            key={hex.id}
            href={`#terrain-${hex.terrain}`}
            // Les terrains sans ressource restent discrets : les gisements ressortent.
            opacity={hex.terrain === 'plains' || hex.terrain === 'water' ? 0.45 : 1}
            x={hex.cx - TERRAIN_ICON_SIZE / 2}
            y={hex.cy - TERRAIN_ICON_SIZE / 2}
            width={TERRAIN_ICON_SIZE}
            height={TERRAIN_ICON_SIZE}
          />
        ))}
      </g>
    </g>
  )
})

/**
 * Portée des expéditions, depuis le village et ses colonies : les cases à portée sont éclaircies, et leur contour est tracé
 * d'un trait pointillé.
 */
const RangeLayer = memo(function RangeLayer({
  settlements,
  hexes,
  seed,
}: {
  settlements: Settlement[]
  hexes: MapHex[]
  seed: number
}) {
  const { inRange, contour } = useMemo(() => {
    const reaches = (hex: Hex) => expeditionOrigin(settlements, hex) !== null
    const near = hexes.filter(reaches)
    const edges: string[] = []
    for (const hex of near) {
      for (let i = 0; i < 6; i++) {
        // Le côté i fait face à la case voisine située dans la direction 60 × i degrés.
        const angle = (Math.PI / 3) * i
        const next = hexAt(
          hex.cx + Math.cos(angle) * SQ3,
          hex.cy + Math.sin(angle) * SQ3,
          mapSizeOf(seed),
        )
        if (next && reaches(next)) continue
        const a = angle - Math.PI / 6
        const b = angle + Math.PI / 6
        edges.push(
          `M${(hex.cx + Math.cos(a)).toFixed(3)} ${(hex.cy + Math.sin(a)).toFixed(3)}L${(hex.cx + Math.cos(b)).toFixed(3)} ${(hex.cy + Math.sin(b)).toFixed(3)}`,
        )
      }
    }
    return { inRange: near.filter((hex) => isClaimable(hex, seed)), contour: edges.join('') }
  }, [settlements, hexes, seed])
  return (
    <g pointerEvents="none">
      {inRange.map((hex) => (
        <use key={hex.id} href="#hex" x={hex.cx} y={hex.cy} fill="#fff8e0" opacity="0.28" />
      ))}
      <path
        d={contour}
        fill="none"
        stroke="#fff8e0"
        strokeWidth="0.16"
        strokeDasharray="0.4 0.25"
        strokeLinecap="round"
      />
    </g>
  )
})

/** Fenêtre visible de la carte, maintenue sur la carte : on ne fait pas défiler que de la mer. */
function clamp(v: { x: number; y: number; w: number }, ratio: number, side: number) {
  const width = widthOf(side)
  const w = Math.max(10, Math.min(width + 2, v.w))
  const keep = (value: number, size: number, total: number) =>
    size >= total + 2 ? (total - size) / 2 : Math.max(-1, Math.min(total + 1 - size, value))
  return { w, x: keep(v.x, w, width), y: keep(v.y, w * ratio, heightOf(side)) }
}

/** Position d'une armée entre deux points, selon l'avancement de son trajet. */
/**
 * Avancée d'une expédition, en nombre de pas depuis son lieu de départ : à l'aller, selon le
 * temps écoulé ; après un rappel, en sens inverse, jusqu'au retour.
 */
function marchProgress(expedition: Expedition, now: number) {
  const steps = expedition.path?.length ?? 1
  const stepMs = expedition.stepMs ?? (expedition.arrivesAt - expedition.at) / steps
  const reached = (at: number) => Math.min(steps, Math.max(0, (at - expedition.at) / stepMs))
  if (expedition.recalledAt === undefined || expedition.returnsAt === undefined) return reached(now)
  const turned = reached(expedition.recalledAt)
  const back =
    (now - expedition.recalledAt) / Math.max(1, expedition.returnsAt - expedition.recalledAt)
  return turned * (1 - Math.max(0, Math.min(1, back)))
}

/**
 * Avancée d'un raid, en nombre de pas depuis son lieu de départ : à l'aller jusqu'au village
 * visé, puis au retour ; après un rappel, en sens inverse depuis le point du demi-tour.
 */
function raidProgress(campaign: Campaign, steps: number, now: number) {
  const span = (from: number, to: number, at: number) =>
    Math.max(0, Math.min(1, (at - from) / Math.max(1, to - from)))
  const outward = (at: number) => steps * span(campaign.at, campaign.arrivesAt, at)
  if (campaign.recalledAt !== undefined) {
    const turned = outward(campaign.recalledAt)
    return turned * (1 - span(campaign.recalledAt, campaign.returnsAt, now))
  }
  if (now < campaign.arrivesAt) return outward(now)
  return steps * (1 - span(campaign.arrivesAt, campaign.returnsAt, now))
}

/** Point d'une ligne brisée, à une distance donnée en nombre de segments depuis son début. */
function pointAlong(points: { x: number; y: number }[], distance: number) {
  const i = Math.max(0, Math.min(points.length - 2, Math.floor(distance)))
  const a = points[i] ?? points[0] ?? { x: 0, y: 0 }
  const b = points[i + 1] ?? a
  return along(a, b, distance - i)
}

function along(from: { x: number; y: number }, to: { x: number; y: number }, p: number) {
  const t = Math.max(0, Math.min(1, p))
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
}

export interface HexMapProps {
  villages: MapVillage[]
  colonies: MapColony[]
  /** Village principal et colonies du joueur, d'où partent ses expéditions. */
  settlements: Settlement[]
  tiles: OwnedTile[]
  campaigns: Campaign[]
  expeditions: Expedition[]
  me: string
  now: number
  /** Graine de la carte, dont découle le terrain de chaque case. */
  seed: number
  /** Chemin d'une expédition en préparation, tracé sur la carte. */
  route?: { origin: Hex; path: Hex[] } | null
  selected: string | null
  onSelect: (tileId: string) => void
  /** Cases encore à prendre pour unifier un territoire : elles sont signalées sur la carte. */
  highlight?: string[]
  /** Bâtiments de la capitale du joueur, posés sur leur case. */
  buildings?: { tileId: string; icon: string; label: string }[]
  /** Règles des ères : les ressources spéciales sont montrées sur la carte. */
  specials?: boolean
  /** Armées en route des autres seigneurs de la partie. */
  foreign?: MarchView[]
}

/**
 * Carte de guerre interactive : cases hexagonales du royaume, terres tenues aux couleurs de
 * leur seigneur, villages, armées et expéditions en marche. Elle se déplace en glissant, se
 * zoome à la molette, en pinçant ou par les boutons, et se parcourt au clavier avec les flèches.
 */

/**
 * Calques de la carte qui ne bougent qu'avec leurs données : mémoïsés, ils ne se redessinent
 * ni à chaque tic de l'horloge, ni quand on fait glisser ou zoomer la carte.
 */
const TilesLayer = memo(function TilesLayer({
  tiles,
  bannerOf,
  me,
}: {
  tiles: HexMapProps['tiles']
  bannerOf: (playerId: string) => string
  me: string
}) {
  return (
    <g pointerEvents="none">
      {tiles.map((tile) => {
        const hex = hexOf(tile.tileId)
        if (!hex) return null
        const c = hexCenter(hex)
        const color = bannerOf(tile.ownerId)
        // Terre unifiée : la couleur de son seigneur demeure, sans drapeau ni garnison.
        if (tile.unified) {
          return (
            <use
              key={tile.tileId}
              href="#hex"
              x={c.x}
              y={c.y}
              fill={color}
              fillOpacity={tile.ownerId === me ? 0.6 : 0.5}
              stroke={color}
              strokeWidth="0.1"
            />
          )
        }
        return (
          <g key={tile.tileId} transform={`translate(${c.x} ${c.y})`}>
            <use
              href="#hex"
              fill={color}
              fillOpacity={tile.ownerId === me ? 0.55 : 0.45}
              stroke={color}
              strokeWidth="0.16"
            />
            <path
              d="M -0.05 -0.75 v 1.05 M -0.05 -0.75 l 0.55 0.18 l -0.55 0.18"
              stroke="#3a2614"
              strokeWidth="0.07"
              fill={color}
            />
            <text
              y="0.62"
              fontSize="0.42"
              textAnchor="middle"
              fill="#fff"
              stroke="#3a2614"
              strokeWidth="0.08"
              paintOrder="stroke"
              fontWeight="700"
            >
              {tile.garrison}
            </text>
          </g>
        )
      })}
    </g>
  )
})

const ColoniesLayer = memo(function ColoniesLayer({
  colonies,
  bannerOf,
}: {
  colonies: HexMapProps['colonies']
  bannerOf: (playerId: string) => string
}) {
  return (
    <g pointerEvents="none">
      {colonies.map((colony) => {
        const hex = hexOf(colony.tileId)
        if (!hex) return null
        const c = hexCenter(hex)
        const color = bannerOf(colony.playerId)
        return (
          <g key={colony.tileId} transform={`translate(${c.x} ${c.y})`}>
            <use
              href="#hex"
              fill={color}
              stroke={colony.me ? '#fff' : '#3a2614'}
              strokeWidth="0.14"
              transform="scale(0.82)"
            />
            <g color="#fff">
              <MapIcon name={colony.borough ? 'castle' : 'houses'} x={0} y={0} size={0.8} />
            </g>
            <text
              className="map-name"
              y="1.45"
              fontSize="0.55"
              textAnchor="middle"
              paintOrder="stroke"
            >
              {colony.name}
            </text>
          </g>
        )
      })}
    </g>
  )
})

const BuildingsLayer = memo(function BuildingsLayer({
  buildings,
}: {
  buildings: NonNullable<HexMapProps['buildings']>
}) {
  return (
    <g pointerEvents="none">
      {buildings.map(({ tileId, icon, label }) => {
        const hex = hexOf(tileId)
        if (!hex) return null
        const c = hexCenter(hex)
        return (
          <g key={tileId} color="#fff8e0">
            <title>{label}</title>
            <circle cx={c.x} cy={c.y} r={0.62} fill="#3a2a14" stroke="#e2a94f" strokeWidth={0.06} />
            <MapIcon name={icon} x={c.x} y={c.y} size={0.8} />
          </g>
        )
      })}
    </g>
  )
})

const VillagesLayer = memo(function VillagesLayer({
  villages,
}: {
  villages: HexMapProps['villages']
}) {
  return (
    <g pointerEvents="none">
      {villages.map((village) => {
        const c = hexCenter(village)
        const color = BANNER_COLORS[village.banner]
        return (
          <g
            key={village.playerId}
            transform={`translate(${c.x} ${c.y})`}
            className="map-village"
            data-me={village.me}
          >
            {village.online && !village.me && (
              <motion.circle
                r="1"
                fill="none"
                stroke="#3fae5a"
                strokeWidth="0.12"
                animate={{ r: [0.9, 1.7], opacity: [0.9, 0] }}
                transition={{ repeat: Infinity, duration: 1.8, ease: 'easeOut' }}
              />
            )}
            <use
              href="#hex"
              fill={color}
              stroke={village.me ? '#fff' : '#3a2614'}
              strokeWidth="0.18"
            />
            <g color="#fff">
              <MapIcon name={EMBLEMS[village.emblem]} x={0} y={0} size={1.05} />
            </g>
            <text
              className="map-name"
              y="1.75"
              fontSize="0.7"
              textAnchor="middle"
              paintOrder="stroke"
            >
              {village.me ? 'Vous' : village.name}
            </text>
          </g>
        )
      })}
    </g>
  )
})

export function HexMap({
  villages,
  colonies,
  settlements,
  tiles,
  campaigns,
  expeditions,
  me,
  now,
  seed,
  route = null,
  selected,
  onSelect,
  highlight = [],
  buildings = [],
  specials = false,
  foreign = [],
}: HexMapProps) {
  // Le premier lieu est le village du joueur, à la case choisie à sa fondation.
  const home = settlements[0]?.hex ?? coordinatesOf(me)
  const homeCenter = hexCenter(home)
  const hexes = useMemo(() => hexesOf(seed), [seed])
  const size = mapSizeOf(seed)
  /** Fenêtre maintenue sur la carte, de la taille de celle-ci. */
  const keepOnMap = useCallback(
    (v: { x: number; y: number; w: number }, ratio: number) => clamp(v, ratio, size),
    [size],
  )
  const svg = useRef<SVGSVGElement>(null)
  // Case du village, lue par l'ajustement du premier affichage sans le relancer.
  const homeRef = useRef(home)
  homeRef.current = home
  // Fenêtre visible, en unités du dessin : elle s'ouvre centrée sur le village du joueur.
  const [view, setView] = useState(() =>
    keepOnMap({ x: homeCenter.x - 14, y: homeCenter.y - 10, w: 28 }, DEFAULT_RATIO),
  )
  // Proportions réelles de la carte : plus haute que large sur un téléphone.
  const [ratio, setRatio] = useState(DEFAULT_RATIO)
  // Le village change de case avec une nouvelle carte : la vue se recentre sur lui.
  const homeKey = `${home.x}-${home.y}`
  const shownHome = useRef(homeKey)
  useEffect(() => {
    if (shownHome.current === homeKey) return
    shownHome.current = homeKey
    const c = hexCenter(home)
    setView((v) => keepOnMap({ x: c.x - v.w / 2, y: c.y - (v.w * ratio) / 2, w: v.w }, ratio))
  }, [homeKey, home, ratio, keepOnMap])
  useEffect(() => {
    const node = svg.current
    if (!node) return
    // Au premier affichage, le zoom suit la taille réelle de la carte : environ 36 pixels par
    // case, centré sur le village. Ensuite, seul le cadrage s'adapte aux nouvelles proportions.
    let first = true
    const observer = new ResizeObserver(() => {
      const { width, height } = node.getBoundingClientRect()
      if (width === 0) return
      const next = height / width
      setRatio(next)
      if (first) {
        first = false
        const w = Math.max(16, Math.min(48, width / 36))
        const c = hexCenter(homeRef.current)
        setView(keepOnMap({ x: c.x - w / 2, y: c.y - (w * next) / 2, w }, next))
        return
      }
      setView((v) => keepOnMap(v, next))
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [keepOnMap])
  // Doigts posés sur la carte : deux doigts la zooment en pinçant.
  const touches = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ distance: number; w: number; anchor: { x: number; y: number } } | null>(
    null,
  )
  const [hover, setHover] = useState<string | null>(null)
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null)
  const h = view.w * ratio

  /** Point du dessin sous le pointeur. */
  function toMap(clientX: number, clientY: number) {
    const box = svg.current?.getBoundingClientRect()
    if (!box) return null
    return {
      x: view.x + ((clientX - box.left) / box.width) * view.w,
      y: view.y + ((clientY - box.top) / box.height) * h,
    }
  }

  function zoom(factor: number, around?: { x: number; y: number }) {
    setView((v) => {
      const c = around ?? { x: v.x + v.w / 2, y: v.y + (v.w * ratio) / 2 }
      const w = Math.max(10, Math.min(widthOf(size) + 2, v.w * factor))
      const k = w / v.w
      return keepOnMap({ w, x: c.x - (c.x - v.x) * k, y: c.y - (c.y - v.y) * k }, ratio)
    })
  }

  // La molette zoome sur la carte sans faire défiler la page : l'écouteur doit être actif.
  const wheel = useRef<(e: globalThis.WheelEvent) => void>(() => {})
  wheel.current = (e) => {
    e.preventDefault()
    zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15, toMap(e.clientX, e.clientY) ?? undefined)
  }
  useEffect(() => {
    const node = svg.current
    if (!node) return
    const listener = (e: globalThis.WheelEvent) => wheel.current(e)
    node.addEventListener('wheel', listener, { passive: false })
    return () => node.removeEventListener('wheel', listener)
  }, [])

  /** Garde le pointeur sur la carte pendant un geste, même s'il en sort. */
  function capture(e: PointerEvent<SVGSVGElement>) {
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Le pointeur n'est déjà plus actif : le geste continue sans capture.
    }
  }

  /** Milieu et écart des deux doigts posés sur la carte. */
  function fingers() {
    const [a, b] = [...touches.current.values()]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) }
  }

  function onPointerDown(e: PointerEvent<SVGSVGElement>) {
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (touches.current.size === 2) {
      // Second doigt : le glissement devient un pincement, qui ne choisit aucune case.
      const f = fingers()
      const anchor = toMap(f.x, f.y)
      if (anchor) pinch.current = { distance: Math.max(f.distance, 1), w: view.w, anchor }
      if (drag.current) drag.current.moved = true
      capture(e)
      return
    }
    drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }
  }
  function onPointerMove(e: PointerEvent<SVGSVGElement>) {
    const box = svg.current?.getBoundingClientRect()
    if (touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    }
    const p0 = pinch.current
    if (p0 && box && touches.current.size === 2) {
      const f = fingers()
      const w = Math.max(
        10,
        Math.min(widthOf(size) + 2, (p0.w * p0.distance) / Math.max(f.distance, 1)),
      )
      // Le point de la carte saisi entre les doigts reste sous les doigts.
      setView(
        keepOnMap(
          {
            w,
            x: p0.anchor.x - ((f.x - box.left) / box.width) * w,
            y: p0.anchor.y - ((f.y - box.top) / box.height) * w * ratio,
          },
          ratio,
        ),
      )
      return
    }
    const d = drag.current
    if (d && box && e.buttons === 1) {
      const dx = e.clientX - d.x
      const dy = e.clientY - d.y
      if (!d.moved && Math.hypot(dx, dy) > 5) {
        d.moved = true
        capture(e)
      }
      if (d.moved) {
        setView((v) =>
          keepOnMap(
            { ...v, x: d.vx - (dx / box.width) * v.w, y: d.vy - (dy / box.height) * h },
            ratio,
          ),
        )
      }
      return
    }
    const p = toMap(e.clientX, e.clientY)
    const hex = p && hexAt(p.x, p.y, size)
    setHover(hex ? tileIdOf(hex) : null)
  }
  function onPointerUp(e: PointerEvent<SVGSVGElement>) {
    touches.current.delete(e.pointerId)
    if (pinch.current) {
      // Fin du pincement : le doigt restant ne déplace ni ne choisit rien.
      if (touches.current.size < 2) pinch.current = null
      drag.current = null
      return
    }
    const d = drag.current
    drag.current = null
    // Sans appui enregistré (fin d'un pincement) ou après un glissement, rien n'est choisi.
    if (!d || d.moved) return
    const p = toMap(e.clientX, e.clientY)
    const hex = p && hexAt(p.x, p.y, size)
    if (hex) onSelect(tileIdOf(hex))
  }

  // Les flèches déplacent la case choisie ; la carte la suit.
  function onKeyDown(e: KeyboardEvent<SVGSVGElement>) {
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }
    if (e.key === '+' || e.key === '=') return zoom(1 / 1.2)
    if (e.key === '-') return zoom(1.2)
    const move = moves[e.key]
    if (!move) return
    e.preventDefault()
    const from = (selected && hexOf(selected)) || home
    const next = {
      x: Math.max(0, Math.min(size - 1, from.x + move[0])),
      y: Math.max(0, Math.min(size - 1, from.y + move[1])),
    }
    onSelect(tileIdOf(next))
    const c = hexCenter(next)
    setView((v) => {
      const vh = v.w * ratio
      const inside = c.x > v.x + 2 && c.x < v.x + v.w - 2 && c.y > v.y + 2 && c.y < v.y + vh - 2
      return inside ? v : keepOnMap({ ...v, x: c.x - v.w / 2, y: c.y - vh / 2 }, ratio)
    })
  }

  const bannerOf = useMemo(() => {
    const colors = new Map<string, string>()
    for (const village of villages) colors.set(village.playerId, BANNER_COLORS[village.banner])
    return (playerId: string) => colors.get(playerId) ?? '#777'
  }, [villages])

  const selectedHex = selected ? hexOf(selected) : null
  const hoverHex = hover && hover !== selected ? hexOf(hover) : null

  return (
    <div className="hex-map">
      <svg
        ref={svg}
        viewBox={`${view.x} ${view.y} ${view.w} ${h}`}
        role="application"
        aria-label="Carte du royaume : glissez pour vous déplacer, molette pour zoomer, flèches pour choisir une case"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: la carte se parcourt au clavier, avec les flèches.
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={(e) => {
          touches.current.delete(e.pointerId)
          pinch.current = null
          drag.current = null
        }}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKeyDown}
      >
        <defs>
          <polygon id="hex" points={HEX_POINTS} />
        </defs>
        <rect
          x={-50}
          y={-50}
          width={widthOf(size) + 100}
          height={heightOf(size) + 100}
          fill="#5b8fb3"
        />
        <TerrainLayer hexes={hexes} />
        <RangeLayer settlements={settlements} hexes={hexes} seed={seed} />

        {/* Terres tenues, aux couleurs de la bannière de leur seigneur. */}
        <TilesLayer tiles={tiles} bannerOf={bannerOf} me={me} />

        {/* Cases qui manquent à l'unification d'un territoire. */}
        <g pointerEvents="none" className="unify-missing">
          {highlight.map((tileId) => {
            const hex = hexOf(tileId)
            if (!hex) return null
            return (
              <use
                key={tileId}
                href="#hex"
                {...xy(hex)}
                fill="#ffc83d"
                fillOpacity="0.18"
                stroke="#ffc83d"
                strokeWidth="0.14"
                strokeDasharray="0.3 0.2"
              />
            )
          })}
        </g>

        {hoverHex && (
          <use
            href="#hex"
            {...xy(hoverHex)}
            fill="none"
            stroke="#fff"
            strokeWidth="0.12"
            pointerEvents="none"
          />
        )}

        {/* Trajets des raids et des expéditions. */}
        <g pointerEvents="none">
          {campaigns.map((campaign) => {
            const target = villages.find((village) => village.playerId === campaign.targetId)
            const to = hexCenter(target ?? coordinatesOf(campaign.targetId))
            const origin = campaign.from ? hexOf(campaign.from) : null
            const start = origin ? hexCenter(origin) : homeCenter
            // Le chemin suivi, case par case ; un raid ancien va tout droit.
            const points = campaign.path
              ? [
                  start,
                  ...campaign.path
                    .map(hexOf)
                    .filter((h): h is Hex => h !== null)
                    .map(hexCenter),
                ]
              : [start, to]
            const recalled = campaign.recalledAt !== undefined
            const outbound = now < campaign.arrivesAt && !recalled
            const pos = pointAlong(points, raidProgress(campaign, points.length - 1, now))
            return (
              <g key={campaign.raidId} opacity={recalled ? 0.75 : 1}>
                <polyline
                  points={points.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="none"
                  stroke={recalled ? '#5b6b7a' : '#5b1a1a'}
                  strokeWidth="0.12"
                  strokeLinejoin="round"
                  strokeDasharray="0.35 0.3"
                />
                <Token
                  x={pos.x}
                  y={pos.y}
                  color={recalled ? '#5b6b7a' : outbound ? '#b3261e' : '#2f7d4a'}
                  icon={recalled ? 'white-flag' : outbound ? 'swords' : 'bag'}
                />
              </g>
            )
          })}
          {expeditions.map((expedition) => {
            const hex = hexOf(expedition.tileId)
            if (!hex) return null
            const origin = expedition.from ? hexOf(expedition.from) : null
            const start = origin ? hexCenter(origin) : homeCenter
            // Le chemin suivi, case par case ; une expédition ancienne va tout droit.
            const steps = (expedition.path ?? [expedition.tileId])
              .map(hexOf)
              .filter((h): h is Hex => h !== null)
              .map(hexCenter)
            const points = [start, ...steps]
            const recalled = expedition.recalledAt !== undefined
            const pos = pointAlong(points, marchProgress(expedition, now))
            return (
              <g key={expedition.expeditionId} opacity={recalled ? 0.75 : 1}>
                <polyline
                  points={points.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="none"
                  stroke={recalled ? '#5b6b7a' : '#3a2614'}
                  strokeWidth="0.12"
                  strokeLinejoin="round"
                  strokeDasharray="0.25 0.25"
                />
                {!recalled && (
                  <use
                    href="#hex"
                    x={points.at(-1)?.x}
                    y={points.at(-1)?.y}
                    fill="none"
                    stroke="#3a2614"
                    strokeWidth="0.1"
                    strokeDasharray="0.3 0.2"
                  />
                )}
                <Token
                  x={pos.x}
                  y={pos.y}
                  color={recalled ? '#5b6b7a' : '#c98a1e'}
                  icon={recalled ? 'white-flag' : 'flag'}
                />
              </g>
            )
          })}

          {/* Armées des autres seigneurs, en route, aux couleurs de leur bannière. */}
          {foreign.map((march) => {
            const points = march.path
              .map(hexOf)
              .filter((h): h is Hex => h !== null)
              .map(hexCenter)
            if (points.length === 0) return null
            // Pas accomplis : l'armée atteint la première case après un pas.
            const moving = march.status === 'marching'
            const done = moving ? (now - march.startedAt) / march.stepMs - 1 : march.index
            const pos = pointAlong(points, Math.max(0, Math.min(points.length - 1, done)))
            const banner = villages.find((v) => v.playerId === march.playerId)?.banner
            const color =
              march.status === 'recalled' ? '#5b6b7a' : banner ? BANNER_COLORS[banner] : '#7a3fb0'
            return (
              <g key={march.expeditionId} opacity={march.status === 'recalled' ? 0.7 : 0.95}>
                <title>
                  {`${march.playerName} · ${march.units} unité${march.units > 1 ? 's' : ''}${
                    march.raid ? ' · raid' : march.settle ? ' · colon' : ''
                  }${march.status === 'recalled' ? ' · rappelée' : ''}${
                    march.detail
                      ? ` — ${Object.entries(march.detail)
                          .filter(([, n]) => n > 0)
                          .map(([u, n]) => `${n} ${look(u).label.toLowerCase()}`)
                          .join(', ')}`
                      : ''
                  }`}
                </title>
                <polyline
                  points={points.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="none"
                  stroke={color}
                  strokeWidth="0.1"
                  strokeLinejoin="round"
                  strokeDasharray="0.2 0.25"
                  opacity="0.8"
                />
                <Token
                  x={pos.x}
                  y={pos.y}
                  color={color}
                  icon={march.raid ? 'swords' : march.settle ? 'houses' : 'flag'}
                />
              </g>
            )
          })}

          {/* Chemin en cours de tracé : de la case de départ à la case visée. */}
          {route && route.path.length > 0 && (
            <g>
              <polyline
                points={[route.origin, ...route.path]
                  .map(hexCenter)
                  .map((p) => `${p.x},${p.y}`)
                  .join(' ')}
                fill="none"
                stroke="#fff2c6"
                strokeWidth="0.22"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.95"
              />
              {route.path.map((step, i) => {
                const c = hexCenter(step)
                const last = i === route.path.length - 1
                return (
                  <circle
                    key={tileIdOf(step)}
                    cx={c.x}
                    cy={c.y}
                    r={last ? 0.32 : 0.16}
                    fill={last ? '#e2a94f' : '#fff2c6'}
                    stroke="#3a2614"
                    strokeWidth="0.06"
                  />
                )
              })}
            </g>
          )}
        </g>

        {/* Colonies : plus petites que les villages, aux couleurs de leur fondateur. */}
        <ColoniesLayer colonies={colonies} bannerOf={bannerOf} />

        {specials && <SpecialsLayer hexes={hexes} seed={seed} />}

        {/* Bâtiments de la capitale du joueur, chacun sur sa case. */}
        <BuildingsLayer buildings={buildings} />

        {/* Villages, avec leur emblème et la couleur de leur bannière. */}
        <VillagesLayer villages={villages} />

        {selectedHex && (
          <motion.use
            key={selected}
            href="#hex"
            {...xy(selectedHex)}
            fill="none"
            stroke="#ffd23f"
            strokeWidth="0.22"
            pointerEvents="none"
            initial={{ opacity: 0 }}
            animate={{ opacity: [1, 0.45, 1] }}
            transition={{ repeat: Infinity, duration: 1.4 }}
          />
        )}
      </svg>

      <div className="hex-controls">
        <button type="button" aria-label="Zoomer" onClick={() => zoom(1 / 1.3)}>
          +
        </button>
        <button type="button" aria-label="Dézoomer" onClick={() => zoom(1.3)}>
          −
        </button>
        <button
          type="button"
          aria-label="Revenir à mon village"
          onClick={() =>
            setView((v) =>
              keepOnMap(
                { ...v, x: homeCenter.x - v.w / 2, y: homeCenter.y - (v.w * ratio) / 2 },
                ratio,
              ),
            )
          }
        >
          ⌂
        </button>
      </div>
      <ul className="hex-legend" aria-label="Légende">
        {(['fields', 'forest', 'hills', 'goldvein', 'ironvein', 'ruins'] as const).map((t) => (
          <li key={t}>
            <i style={{ background: TERRAIN_COLORS[t] }} /> {TERRAIN_LABELS[t]}
          </li>
        ))}
        <li>
          <i className="range" /> À portée
        </li>
      </ul>
    </div>
  )
}

/** Coordonnées du centre d'une case, sous la forme attendue par un élément use. */
function xy(hex: Hex) {
  const c = hexCenter(hex)
  return { x: c.x, y: c.y }
}

/** Jeton d'une armée en marche. */
function Token({ x, y, color, icon }: { x: number; y: number; color: string; icon: IconName }) {
  return (
    <g transform={`translate(${x} ${y})`} color="#fff">
      <circle r="0.62" fill={color} stroke="#fff" strokeWidth="0.1" />
      <MapIcon name={icon} x={0} y={0} size={0.78} />
    </g>
  )
}
