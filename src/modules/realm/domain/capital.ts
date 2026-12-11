/**
 * La capitale sur la carte, à la manière des quartiers de Civilization : chaque bâtiment est
 * posé sur une case proche du village. Le terrain de la case, et celui de ses voisines,
 * augmentent sa production. TypeScript pur, comme le reste du domaine.
 */
import type { Building } from './catalog'
import {
  type Hex,
  hexDistance,
  hexesWithin,
  hexOf,
  isContinental,
  type MapSeed,
  neighbours,
  type Terrain,
  terrainOf,
  tileIdOf,
} from './world'

/** Distance maximale entre la capitale et la case d'un de ses bâtiments. */
export const BUILD_RADIUS = 3

/** Bâtiments posés sur une case ; le rempart entoure le village lui-même. */
export const PLACED_BUILDINGS: readonly Building[] = [
  'sawmill',
  'quarry',
  'mine',
  'forge',
  'farm',
  'smelter',
  'barracks',
  'harbor',
]

/**
 * Terrains de chaque bâtiment de production, spécialisés : le bonus de sa case (on), selon
 * son terrain, puis un petit bonus par voisine d'un terrain qui le sert (near), compté
 * seulement si sa case lui donne déjà un bonus. Hors de ses terrains, un bâtiment produit
 * sans bonus.
 */
export const TERRAIN_BONUSES: Partial<
  Record<Building, { on: Partial<Record<Terrain, number>>; near: readonly Terrain[] }>
> = {
  sawmill: { on: { forest: 0.25 }, near: ['forest'] },
  quarry: { on: { hills: 0.25 }, near: ['hills', 'mountain'] },
  mine: { on: { goldvein: 0.3, hills: 0.1 }, near: ['goldvein'] },
  farm: { on: { fields: 0.25 }, near: ['fields'] },
  smelter: { on: { ironvein: 0.3, hills: 0.1 }, near: ['ironvein'] },
  harbor: { on: { water: 0.1 }, near: ['water'] },
  // La bibliothèque, comme un campus : sur des ruines.
  library: { on: { ruins: 0.3 }, near: ['ruins'] },
  // La chapelle, comme un lieu saint : sur les hauteurs.
  chapel: { on: { hills: 0.25 }, near: ['mountain'] },
}

/** Terrains favoris de chaque bâtiment : ceux qui lui donnent un bonus sur sa case. */
export const FAVOURITE_TERRAINS: Partial<Record<Building, readonly Terrain[]>> = Object.fromEntries(
  Object.entries(TERRAIN_BONUSES).map(([b, t]) => [b, Object.keys(t?.on ?? {}) as Terrain[]]),
)

/** Bonus par voisine d'un terrain qui sert le bâtiment, et nombre de voisines comptées. */
export const NEIGHBOUR_BONUS = 0.05
export const MAX_NEIGHBOURS = 3

/** Vrai si les bâtiments d'un village se posent sur la carte : dans une partie seulement. */
export const placesBuildings = (seed: MapSeed) => isContinental(seed)

/**
 * Bonus de production d'un bâtiment posé sur une case : une part, ajoutée à 1. Le terrain de
 * sa case donne le bonus principal ; chaque voisine utile (trois au plus) ajoute
 * NEIGHBOUR_BONUS, si la case lui donne déjà un bonus.
 */
export function buildingBonus(building: Building, hex: Hex, seed: MapSeed) {
  const bonuses = TERRAIN_BONUSES[building]
  if (!bonuses) return 0
  const on = bonuses.on[terrainOf(hex, seed)] ?? 0
  if (on === 0) return 0
  const around = neighbours(hex).filter((n) => bonuses.near.includes(terrainOf(n, seed))).length
  return on + Math.min(MAX_NEIGHBOURS, around) * NEIGHBOUR_BONUS
}

/** Raison pour laquelle un bâtiment ne peut pas être posé sur une case ; null s'il le peut. */
export function placementError(
  building: Building,
  tileId: string,
  home: Hex,
  seed: MapSeed,
  taken: readonly string[],
): string | null {
  const hex = hexOf(tileId)
  if (!hex) return 'case inconnue'
  const distance = hexDistance(home, hex)
  if (distance === 0) return 'la case du village est celle du rempart'
  if (distance > BUILD_RADIUS) return `à plus de ${BUILD_RADIUS} cases du village`
  if (taken.includes(tileId)) return 'un autre bâtiment occupe la case'
  const terrain = terrainOf(hex, seed)
  if (terrain === 'water' || terrain === 'mountain') return 'ni sur l’eau ni sur la montagne'
  if (building === 'harbor' && !neighbours(hex).some((n) => terrainOf(n, seed) === 'water')) {
    return 'le port se bâtit sur la côte'
  }
  return null
}

/** Cases où un bâtiment peut être posé, de la plus favorable à la moins favorable. */
export function placementCandidates(
  building: Building,
  home: Hex,
  seed: MapSeed,
  taken: readonly string[],
): { tileId: string; bonus: number }[] {
  return hexesWithin(home, BUILD_RADIUS)
    .map((hex) => ({ tileId: tileIdOf(hex), bonus: buildingBonus(building, hex, seed) }))
    .filter(({ tileId }) => placementError(building, tileId, home, seed, taken) === null)
    .sort((a, b) => b.bonus - a.bonus || a.tileId.localeCompare(b.tileId))
}

/** Cases des bâtiments de départ, choisies au mieux à la fondation d'une capitale. */
export function autoPlace(
  buildings: readonly Building[],
  home: Hex,
  seed: MapSeed,
): Partial<Record<Building, string>> {
  const placed: Partial<Record<Building, string>> = {}
  for (const building of buildings) {
    const best = placementCandidates(building, home, seed, Object.values(placed) as string[])[0]
    if (best) placed[building] = best.tileId
  }
  return placed
}
