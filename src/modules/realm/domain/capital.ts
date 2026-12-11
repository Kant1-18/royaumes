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

/** Terrains favoris de chaque bâtiment de production : sur sa case, ou autour. */
export const FAVOURITE_TERRAINS: Partial<Record<Building, readonly Terrain[]>> = {
  sawmill: ['forest'],
  quarry: ['hills', 'mountain'],
  mine: ['goldvein', 'hills'],
  farm: ['fields', 'plains'],
  smelter: ['ironvein', 'hills'],
  harbor: ['water'],
  // La bibliothèque, comme un campus : près de la montagne et des ruines.
  library: ['mountain', 'ruins'],
}

/** Bonus d'une case favorite sous le bâtiment, puis par case favorite voisine (trois au plus). */
export const ON_FAVOURITE_BONUS = 0.25
export const NEIGHBOUR_BONUS = 0.1
export const MAX_NEIGHBOURS = 3

/** Vrai si les bâtiments d'un village se posent sur la carte : dans une partie seulement. */
export const placesBuildings = (seed: MapSeed) => isContinental(seed)

/**
 * Bonus de production d'un bâtiment posé sur une case : une part, ajoutée à 1. Une case de son
 * terrain favori ajoute ON_FAVOURITE_BONUS, chaque voisine favorite NEIGHBOUR_BONUS.
 */
export function buildingBonus(building: Building, hex: Hex, seed: MapSeed) {
  const favourite = FAVOURITE_TERRAINS[building]
  if (!favourite) return 0
  const on = favourite.includes(terrainOf(hex, seed)) ? ON_FAVOURITE_BONUS : 0
  const around = neighbours(hex).filter((n) => favourite.includes(terrainOf(n, seed))).length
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
