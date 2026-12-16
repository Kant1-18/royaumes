/**
 * Géographie du royaume, en TypeScript pur : une grille de cases hexagonales, dont le
 * terrain est déduit de sa position. Le même calcul, côté serveur comme dans l'interface,
 * donne toujours la même carte : elle n'a besoin d'être enregistrée nulle part.
 *
 * Les cases sont repérées en coordonnées « décalées » (colonne, ligne) : une ligne impaire
 * est décalée d'une demi-case vers la droite.
 */
import {
  LEGACY_MAP_SIZE,
  MAP_SIZE,
  MAP_SIZES,
  MAX_MAP_SIZE,
  type MapSizeName,
  type Stock,
} from './catalog'

/** Terrains de la carte. */
export const TERRAINS = [
  'plains',
  'fields',
  'forest',
  'hills',
  'goldvein',
  'ironvein',
  'ruins',
  'water',
  'mountain',
] as const
export type Terrain = (typeof TERRAINS)[number]

/**
 * Production par minute qu'une case ajoute au village qui la tient. Un terrain sans
 * production ne se conquiert pas. La montagne, plus riche en pierre que les collines, donne
 * aussi du fer ; elle ne s'atteint qu'avec des sapeurs.
 */
export const TERRAIN_YIELD: Record<Terrain, Partial<Stock>> = {
  plains: { food: 3, wood: 3 },
  fields: { food: 9 },
  forest: { wood: 9 },
  hills: { stone: 8 },
  goldvein: { gold: 5 },
  ironvein: { iron: 5 },
  ruins: { wood: 4, food: 4, gold: 4 },
  water: {},
  mountain: { stone: 12, iron: 6 },
}

/** Terrains que les armées ne traversent pas. */
export const IMPASSABLE: readonly Terrain[] = ['water']

/**
 * Terrains qu'une armée ne franchit, et n'occupe, qu'accompagnée de sapeurs : le nombre
 * minimal de sapeurs qu'elle doit compter.
 */
export const SAPPERS_REQUIRED: Partial<Record<Terrain, number>> = { mountain: 2 }

/** Plus longue marche qu'une armée peut entreprendre, en nombre de cases. */
export const MAX_MARCH = 14

/** Plus longue marche d'un raid contre un village : il traverse toute la carte s'il le faut. */
export const MAX_RAID_MARCH = 60

/** Distance maximale, en cases, entre un village et la case qu'il veut occuper. */
export const EXPEDITION_RANGE = 6

/** Distance maximale depuis une colonie, plus petite que celle du village principal. */
export const COLONY_RANGE = 4

/** Distance maximale depuis une terre unifiée : les deux cases qui l'entourent. */
export const UNIFIED_REACH = 2

/** Position d'une case. */
export interface Hex {
  x: number
  y: number
}

/** Identifiant d'une case : « colonne-ligne ». */
export const tileIdOf = ({ x, y }: Hex) => `${x}-${y}`

/** Case désignée par un identifiant ; null s'il est mal formé ou hors de la carte. */
export function hexOf(tileId: string): Hex | null {
  const match = /^(\d{1,3})-(\d{1,3})$/.exec(tileId)
  if (!match) return null
  const x = Number(match[1])
  const y = Number(match[2])
  return x < MAX_MAP_SIZE && y < MAX_MAP_SIZE ? { x, y } : null
}

/** Coordonnées « cubiques » d'une case, dans lesquelles la distance se calcule simplement. */
function cube({ x, y }: Hex) {
  const q = x - (y - (y & 1)) / 2
  return { q, r: y, s: -q - y }
}

/** Distance entre deux cases, en nombre de pas d'une case à sa voisine. */
export function hexDistance(a: Hex, b: Hex) {
  const p = cube(a)
  const q = cube(b)
  return Math.max(Math.abs(p.q - q.q), Math.abs(p.r - q.r), Math.abs(p.s - q.s))
}

/** Nombre pseudo-aléatoire de [0, 1), déterminé par deux entiers et une graine. */
function hash(x: number, y: number, seed: number) {
  let h = Math.imul(x, 374_761_393) ^ Math.imul(y, 668_265_263) ^ Math.imul(seed, 2_147_483_647)
  h = Math.imul(h ^ (h >>> 13), 1_274_126_177)
  return ((h ^ (h >>> 16)) >>> 0) / 4_294_967_296
}

/** Bruit lisse : valeurs aléatoires aux nœuds d'un treillis, interpolées entre eux. */
function noise(x: number, y: number, scale: number, seed: number) {
  const gx = x / scale
  const gy = y / scale
  const x0 = Math.floor(gx)
  const y0 = Math.floor(gy)
  const fx = gx - x0
  const fy = gy - y0
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)
  const top = hash(x0, y0, seed) * (1 - sx) + hash(x0 + 1, y0, seed) * sx
  const bottom = hash(x0, y0 + 1, seed) * (1 - sx) + hash(x0 + 1, y0 + 1, seed) * sx
  return top * (1 - sy) + bottom * sy
}

/**
 * Graine de la carte : la carte d'origine a la graine 0. Une nouvelle carte, tirée par un
 * administrateur, en reçoit une autre ; le terrain de chaque case en découle.
 */
export type MapSeed = number

/**
 * Graines des cartes de continents : toute carte tirée depuis leur ajout en reçoit une. Les
 * cartes plus anciennes gardent leur terrain, et leur côté de LEGACY_MAP_SIZE cases.
 */
export const CONTINENT_SEED_BASE = 10_000_000

/** Vrai pour une carte de continents, séparés par la mer. */
export const isContinental = (seed: MapSeed) => seed >= CONTINENT_SEED_BASE

/**
 * La taille d'une carte de continents est inscrite dans sa graine, par tranches de dix
 * millions : la première (les cartes tirées avant le choix de la taille) est la taille
 * normale, puis viennent la petite, la grande et l'immense.
 */
const SIZE_BANDS: readonly MapSizeName[] = ['normal', 'small', 'large', 'huge']
const BAND = 10_000_000

/** Graine d'une carte de continents de cette taille, d'après un tirage de [0, 1 000 000). */
export const seedForSize = (size: MapSizeName, draw: number): MapSeed =>
  CONTINENT_SEED_BASE + SIZE_BANDS.indexOf(size) * BAND + 1 + (draw % 999_999)

/** Nom de la taille de carte d'une graine (normale pour une carte ancienne). */
export function mapSizeNameOf(seed: MapSeed): MapSizeName {
  if (!isContinental(seed)) return 'normal'
  return SIZE_BANDS[Math.floor((seed - CONTINENT_SEED_BASE) / BAND)] ?? 'normal'
}

/** Côté de la carte d'une graine, en cases. */
export const mapSizeOf = (seed: MapSeed) =>
  isContinental(seed) ? MAP_SIZES[mapSizeNameOf(seed)] : LEGACY_MAP_SIZE

/** Marge de mer qui borde une carte de continents. */
const OCEAN_MARGIN = 2

/**
 * Hauteur de terre d'une case, de 0 en haute mer à 1 au cœur d'un continent : chaque
 * continent est un disque déformé, de centre et de rayon tirés de la graine.
 */
function landOf(px: number, py: number, seed: MapSeed) {
  const size = mapSizeOf(seed)
  // Le nombre de continents suit la surface de la carte.
  const count = Math.max(3, Math.round((5 + (seed % 3)) * (size / MAP_SIZE) ** 2))
  const span = size - 16
  let best = 0
  for (let i = 0; i < count; i++) {
    const cx = 8 + hash(i, 1, seed) * span
    const cy = (8 + hash(i, 2, seed) * span) * 0.866
    const radius = 7 + hash(i, 3, seed) * 7
    const d = Math.hypot(px - cx, py - cy) / radius
    best = Math.max(best, 1 - d)
  }
  return best
}

/** Terrain d'une carte de continents : des terres séparées par la mer, bordées d'océan. */
function continentalTerrain({ x, y }: Hex, seed: MapSeed): Terrain {
  const size = mapSizeOf(seed)
  if (x < OCEAN_MARGIN || y < OCEAN_MARGIN || x >= size - OCEAN_MARGIN) return 'water'
  if (y >= size - OCEAN_MARGIN) return 'water'
  const px = x + (y & 1) / 2
  const s = (seed % 1_000_000) * 101
  // Les côtes sont découpées par un bruit qui ronge ou étend les continents.
  const coast = landOf(px, y * 0.866, seed) + (noise(px, y, 4, 13 + s) - 0.5) * 0.55
  if (coast < 0.08) return 'water'
  const relief = noise(px, y, 5, 11 + s) * 0.6 + noise(px, y, 2.5, 12 + s) * 0.4
  const elevation = 0.25 + Math.min(coast, 0.6) * 0.5 + (relief - 0.5) * 0.7
  const moisture = noise(px, y, 6, 21 + s)
  // Lacs intérieurs, rares.
  if (relief < 0.17 && coast > 0.2) return 'water'
  if (elevation > 0.72) return 'mountain'
  const luck = hash(x, y, 31 + s)
  if (luck < 0.012) return 'ruins'
  if (elevation > 0.6) return luck < 0.1 ? 'goldvein' : luck < 0.22 ? 'ironvein' : 'hills'
  if (moisture > 0.58) return 'forest'
  if (moisture < 0.4) return luck < 0.06 ? 'ironvein' : 'fields'
  return 'plains'
}

/** Terrain d'une case : relief et humidité donnent le paysage, le hasard ses gisements. */
export function terrainOf(hex: Hex, seed: MapSeed = 0): Terrain {
  if (isContinental(seed)) return continentalTerrain(hex, seed)
  const { x, y } = hex
  // Une ancienne carte ne mesure que LEGACY_MAP_SIZE cases : la mer l'entoure au-delà.
  if (x >= LEGACY_MAP_SIZE || y >= LEGACY_MAP_SIZE) return 'water'
  // La demi-case de décalage des lignes impaires garde au bruit sa régularité.
  const px = x + (y & 1) / 2
  const s = seed * 101
  const elevation = noise(px, y, 7, 11 + s) * 0.7 + noise(px, y, 3, 12 + s) * 0.3
  const moisture = noise(px, y, 6, 21 + s)
  if (elevation < 0.24) return 'water'
  if (elevation > 0.7) return 'mountain'
  const luck = hash(x, y, 31 + s)
  if (luck < 0.012) return 'ruins'
  if (elevation > 0.6) return luck < 0.1 ? 'goldvein' : luck < 0.22 ? 'ironvein' : 'hills'
  if (moisture > 0.58) return 'forest'
  if (moisture < 0.4) return luck < 0.06 ? 'ironvein' : 'fields'
  return 'plains'
}

/**
 * Pêche d'une case d'eau, sur une carte de continents : la mer s'y occupe avec une flotte.
 * Sur une carte plus ancienne, l'eau ne produit rien et ne s'occupe pas.
 */
export const SEA_YIELD: Partial<Stock> = { food: 4 }

/** Production d'une case ; objet vide pour une case qui ne produit rien. */
export function yieldOf(hex: Hex, seed: MapSeed = 0): Partial<Stock> {
  const terrain = terrainOf(hex, seed)
  if (terrain === 'water') return isContinental(seed) ? SEA_YIELD : {}
  return TERRAIN_YIELD[terrain]
}

/**
 * Vrai si la case peut être occupée : elle produit. La montagne exige des sapeurs
 * (SAPPERS_REQUIRED), et la mer une flotte, qui seule y conduit une armée.
 */
export const isClaimable = (hex: Hex, seed: MapSeed = 0) =>
  Object.keys(yieldOf(hex, seed)).length > 0

/** Lieu d'où partent les expéditions : le village principal ou une colonie, et sa portée. */
export interface Settlement {
  hex: Hex
  range: number
}

/**
 * Lieu d'où part une expédition vers une case : le plus proche des lieux qui l'ont à portée,
 * ou null si aucun ne l'atteint.
 */
export function expeditionOrigin(settlements: Settlement[], tile: Hex): Hex | null {
  let best: { hex: Hex; distance: number } | null = null
  for (const { hex, range } of settlements) {
    const distance = hexDistance(hex, tile)
    if (distance <= range && (!best || distance < best.distance)) best = { hex, distance }
  }
  return best?.hex ?? null
}

// ---------------------------------------------------------------------------
// Emplacement des villages
// ---------------------------------------------------------------------------

/** Terrains que l'on ne veut pas au pied d'un village : l'eau et la montagne. */
const ROUGH: readonly Terrain[] = ['water', 'mountain']

/** Terrains sur lesquels un village peut s'élever : la terre ferme, hors gisements et ruines. */
const SETTLEABLE: readonly Terrain[] = ['plains', 'fields', 'forest', 'hills']

/** Écart minimal entre un village et le bord de la carte. */
const SITE_MARGIN = 3

/** Rayon des environs d'un emplacement, et nombre minimal de cases à conquérir qu'il offre. */
const SURROUNDINGS_RADIUS = 3
const MIN_CLAIMABLE_AROUND = 14

/**
 * Écarts entre villages essayés tour à tour, du plus confortable au plus serré : tant que la
 * carte le permet, un nouveau village s'installe hors de portée d'expédition de ses voisins.
 */
export const VILLAGE_SPACINGS = [8, 6, 4, 2, 1] as const

/** Écarts d'une partie : les capitales s'isolent d'au moins 12 cases tant que la carte le permet. */
export const CAPITAL_SPACINGS = [12, 10, ...VILLAGE_SPACINGS] as const

/**
 * Écarts d'une partie, comptés depuis le territoire des seigneurs (leurs lieux et toutes leurs
 * terres) : une nouvelle capitale s'installe à 10 cases au moins des terres d'autrui tant que
 * la carte le permet (12 de leurs capitales, au début, ses terres de fondation comprises).
 */
export const TERRITORY_SPACINGS = [10, 8, 6, 5, 4, 3, 2, 1] as const

/**
 * Cœur protégé d'une capitale : aucun autre seigneur ne prend une case à cette distance d'elle,
 * où se dressent ses bâtiments.
 */
export const CORE_RADIUS = 3

/** Cases à au plus `radius` pas d'une case, elle exclue, dans les limites de la carte. */
/** Cases de la carte à une distance de 1 à radius d'une case, sans elle. */
export function hexesWithin(center: Hex, radius: number): Hex[] {
  return around(center, radius)
}

function around(center: Hex, radius: number): Hex[] {
  const result: Hex[] = []
  for (let y = center.y - radius; y <= center.y + radius; y++) {
    for (let x = center.x - radius - 1; x <= center.x + radius + 1; x++) {
      if (x < 0 || y < 0 || x >= MAX_MAP_SIZE || y >= MAX_MAP_SIZE) continue
      const d = hexDistance(center, { x, y })
      if (d > 0 && d <= radius) result.push({ x, y })
    }
  }
  return result
}

/**
 * Vrai si la case est un bon emplacement de village : sur la terre ferme, loin du bord,
 * accessible par tous ses voisins, et entourée d'assez de cases à conquérir.
 */
export function isGoodSite(hex: Hex, seed: MapSeed = 0): boolean {
  if (
    hex.x < SITE_MARGIN ||
    hex.y < SITE_MARGIN ||
    hex.x >= mapSizeOf(seed) - SITE_MARGIN ||
    hex.y >= mapSizeOf(seed) - SITE_MARGIN
  ) {
    return false
  }
  if (!SETTLEABLE.includes(terrainOf(hex, seed))) return false
  if (around(hex, 1).some((n) => ROUGH.includes(terrainOf(n, seed)))) return false
  const claimable = around(hex, SURROUNDINGS_RADIUS).filter((n) => isClaimable(n, seed))
  return claimable.length >= MIN_CLAIMABLE_AROUND
}

const sites = new Map<MapSeed, Hex[]>()

/** Bons emplacements d'une carte, calculés une fois par graine : une carte ne change jamais. */
export function villageSites(seed: MapSeed = 0): Hex[] {
  let found = sites.get(seed)
  if (!found) {
    found = []
    const size = mapSizeOf(seed)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) if (isGoodSite({ x, y }, seed)) found.push({ x, y })
    }
    sites.set(seed, found)
  }
  return found
}

/** Empreinte d'une chaîne (FNV-1a sur 32 bits). */
function fingerprint(text: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h
}

/**
 * Emplacement d'un nouveau village : un bon emplacement, aussi loin que possible des villages
 * déjà fondés, parmi lesquels le choix se fait au hasard, d'après la graine (le joueur).
 * Deux fondations simultanées partent ainsi le plus souvent vers des cases différentes.
 * Null si la carte n'a plus aucun emplacement libre.
 */
export function chooseHome(
  occupied: readonly Hex[],
  seed: string,
  mapSeed: MapSeed = 0,
  spacings: readonly number[] = VILLAGE_SPACINGS,
): Hex | null {
  const all = villageSites(mapSeed)
  const far = distanceFrom(occupied, Math.max(0, ...spacings))
  for (const spacing of spacings) {
    const free = all.filter(
      (site) => (far.get(tileIdOf(site)) ?? Number.POSITIVE_INFINITY) >= spacing,
    )
    if (free.length > 0) return free[fingerprint(seed) % free.length] ?? null
  }
  return null
}

/**
 * Distance de chaque case à la plus proche des cases données, jusqu'à limit (au-delà, la case
 * est absente) : un parcours en largeur depuis toutes à la fois, rapide même quand les terres
 * des seigneurs comptent des milliers de cases.
 */
function distanceFrom(sources: readonly Hex[], limit: number): Map<string, number> {
  const found = new Map<string, number>()
  let frontier: Hex[] = []
  for (const hex of sources) {
    const key = tileIdOf(hex)
    if (found.has(key)) continue
    found.set(key, 0)
    frontier.push(hex)
  }
  for (let d = 1; d < limit && frontier.length > 0; d++) {
    const next: Hex[] = []
    for (const hex of frontier) {
      for (const n of neighbours(hex)) {
        const key = tileIdOf(n)
        if (found.has(key)) continue
        found.set(key, d)
        next.push(n)
      }
    }
    frontier = next
  }
  return found
}

// ---------------------------------------------------------------------------
// Chemins
// ---------------------------------------------------------------------------

/** Les six cases voisines d'une case, dans les limites de la carte. */
export function neighbours({ x, y }: Hex): Hex[] {
  // Une ligne impaire est décalée d'une demi-case vers la droite.
  const shift = y & 1
  const steps = [
    [1, 0],
    [-1, 0],
    [shift, -1],
    [shift - 1, -1],
    [shift, 1],
    [shift - 1, 1],
  ]
  return steps
    .map(([dx, dy]) => ({ x: x + (dx ?? 0), y: y + (dy ?? 0) }))
    .filter((h) => h.x >= 0 && h.y >= 0 && h.x < MAX_MAP_SIZE && h.y < MAX_MAP_SIZE)
}

/**
 * Vrai si une armée comptant ce nombre de sapeurs peut entrer sur la case. L'eau ne se
 * franchit qu'en flotte (afloat) : des navires qui portent toutes les troupes de l'armée.
 */
export function canEnter(hex: Hex, sappers: number, seed: MapSeed = 0, afloat = false) {
  const terrain = terrainOf(hex, seed)
  if (IMPASSABLE.includes(terrain)) return afloat
  return sappers >= (SAPPERS_REQUIRED[terrain] ?? 0)
}

/**
 * Plus court chemin d'une case à une autre, en cases franchissables, la case de départ
 * exclue et celle d'arrivée incluse ; null s'il n'y en a pas, ou s'il dépasse maxLength.
 */
export function shortestPath(
  from: Hex,
  to: Hex,
  enter: (hex: Hex) => boolean,
  maxLength = MAX_MARCH,
): Hex[] | null {
  const target = tileIdOf(to)
  const previous = new Map<string, Hex | null>([[tileIdOf(from), null]])
  let frontier: Hex[] = [from]
  for (let depth = 0; depth < maxLength && frontier.length > 0; depth++) {
    const next: Hex[] = []
    for (const hex of frontier) {
      for (const n of neighbours(hex)) {
        const id = tileIdOf(n)
        if (previous.has(id) || !enter(n)) continue
        previous.set(id, hex)
        if (id === target) {
          const path: Hex[] = [n]
          let back = hex
          while (tileIdOf(back) !== tileIdOf(from)) {
            path.unshift(back)
            back = previous.get(tileIdOf(back)) as Hex
          }
          return path
        }
        next.push(n)
      }
    }
    frontier = next
  }
  return null
}

/**
 * Vérifie un chemin tracé par le joueur : il part d'une case voisine du lieu de départ,
 * avance d'une case voisine à l'autre sans repasser deux fois par la même, n'entre que sur
 * des cases franchissables, et ne dépasse pas la longueur permise. Les pas sur les terres du
 * joueur (free) ne comptent pas dans cette longueur : il y circule librement.
 */
export function isValidPath(
  from: Hex,
  path: readonly Hex[],
  sappers: number,
  maxLength: number,
  seed: MapSeed = 0,
  afloat = false,
  free: (tileId: string) => boolean = () => false,
): boolean {
  if (path.length === 0) return false
  if (path.filter((step) => !free(tileIdOf(step))).length > maxLength) return false
  const seen = new Set([tileIdOf(from)])
  let at = from
  for (const step of path) {
    const id = tileIdOf(step)
    if (seen.has(id) || hexDistance(at, step) !== 1 || !canEnter(step, sappers, seed, afloat)) {
      return false
    }
    seen.add(id)
    at = step
  }
  return true
}
