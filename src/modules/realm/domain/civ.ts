/**
 * Règles « à la Civilization » des nouvelles parties, en TypeScript pur : les ères, le Savoir
 * qui les fait passer, et les aménagements (bâtiments de production en plusieurs exemplaires,
 * chacun sur sa case du territoire). Les parties plus anciennes gardent leurs règles.
 */
import { buildingBonus } from './capital'
import { type Building, CATALOG, type Stock, type Unit } from './catalog'
import { CHAPEL_PIETY } from './feudal'
import { BOUNTY_BONUS, SPECIAL_TEXTS, specialOf } from './resources'
import {
  type Hex,
  hexDistance,
  hexesWithin,
  hexOf,
  type MapSeed,
  neighbours,
  terrainOf,
  tileIdOf,
} from './world'

/** Ères de l'histoire, de la première à la dernière. */
export const ERAS = [
  'antiquity',
  'classical',
  'medieval',
  'renaissance',
  'industrial',
  'modern',
] as const
export type Era = (typeof ERAS)[number]

export const ERA_NAMES: Record<Era, string> = {
  antiquity: 'Antiquité',
  classical: 'Époque classique',
  medieval: 'Moyen Âge',
  renaissance: 'Renaissance',
  industrial: 'Ère industrielle',
  modern: 'Ère moderne',
}

/**
 * Prix du passage à chaque ère (par son rang) : du Savoir, et des ressources. L'Antiquité,
 * première ère, est donnée.
 */
export const ERA_COSTS: readonly { science: number; cost: Partial<Stock> }[] = [
  { science: 0, cost: {} },
  { science: 400, cost: { wood: 2_000, stone: 1_500, food: 1_500 } },
  { science: 1_500, cost: { wood: 6_000, stone: 5_000, food: 5_000, gold: 1_000 } },
  { science: 4_500, cost: { wood: 15_000, stone: 12_000, food: 12_000, gold: 4_000, iron: 3_000 } },
  {
    science: 11_000,
    cost: { wood: 35_000, stone: 30_000, food: 30_000, gold: 10_000, iron: 8_000 },
  },
  {
    science: 24_000,
    cost: { wood: 70_000, stone: 60_000, food: 60_000, gold: 25_000, iron: 20_000 },
  },
]

/** Niveau maximal d'un bâtiment, ou d'un aménagement, à chaque ère. */
export const ERA_LEVEL_CAP: readonly number[] = [3, 6, 9, 12, 16, 20]

/** Ère (par son rang) qui débloque chaque bâtiment. */
export const BUILDING_ERA: Record<Building, number> = {
  sawmill: 0,
  quarry: 0,
  farm: 0,
  smelter: 0,
  barracks: 0,
  wall: 0,
  library: 0,
  chapel: 0,
  mine: 1,
  harbor: 1,
  forge: 1,
  // La bibliothèque est déjà là ; le reste suit la liste.
}

/** Ère (par son rang) qui débloque chaque unité. */
export const UNIT_ERA: Record<Unit, number> = {
  soldier: 0,
  spearman: 0,
  archer: 0,
  settler: 1,
  berserker: 1,
  sapper: 1,
  transport: 1,
  knight: 2,
  guardian: 2,
  champion: 3,
  warship: 3,
  warlord: 4,
}

/** Chaque ère franchie renforce les unités de cette part, à l'attaque comme en défense. */
export const ERA_MIGHT = 0.15
export const eraMight = (era: number) => 1 + ERA_MIGHT * Math.max(0, era)

/**
 * Nom des unités à chaque ère (par son rang) : l'armée évolue avec son temps. Une unité
 * absente, ou une ère sans nom, garde le nom de l'unité.
 */
export const UNIT_ERA_NAMES: Partial<Record<Unit, readonly string[]>> = {
  soldier: ['Guerrier', 'Hoplite', 'Homme d’armes', 'Mousquetaire', 'Fusilier', 'Infanterie'],
  spearman: ['Lancier', 'Phalangiste', 'Piquier', 'Piquier', 'Grenadier', 'Infanterie mécanisée'],
  archer: ['Archer', 'Archer composite', 'Arbalétrier', 'Arquebusier', 'Tirailleur', 'Mitrailleur'],
  berserker: ['Berserker', 'Berserker', 'Berserker', 'Lansquenet', 'Commando', 'Forces spéciales'],
  knight: ['Cavalier', 'Cavalier', 'Chevalier', 'Cuirassier', 'Cavalerie', 'Blindé'],
  guardian: ['Gardien', 'Légionnaire', 'Gardien', 'Garde royale', 'Garde', 'Garde mobile'],
  sapper: ['Sapeur', 'Sapeur', 'Sapeur', 'Artificier', 'Génie', 'Génie'],
  champion: ['Champion', 'Champion', 'Champion', 'Conquistador', 'Dragon', 'Para'],
  warlord: ['Seigneur de guerre', 'Général', 'Connétable', 'Maréchal', 'Général', 'Général'],
  transport: ['Galère', 'Galère', 'Cogue', 'Galion', 'Vapeur', 'Transporteur'],
  warship: ['Trirème', 'Trirème', 'Caravelle', 'Frégate', 'Cuirassé', 'Destroyer'],
}

/** Nom d'une unité à une ère ; null si elle garde son nom. */
export const unitNameAt = (unit: Unit, era: number) => UNIT_ERA_NAMES[unit]?.[era] ?? null

/** Ère (par son rang) qui permet la Merveille. */
export const WONDER_ERA = 4

/**
 * Bâtiments de production : on en bâtit autant d'exemplaires qu'on veut, chacun sur sa case
 * (les aménagements). Les autres (caserne, forge, rempart) restent uniques.
 */
export const IMPROVEMENTS: readonly Building[] = [
  'sawmill',
  'quarry',
  'mine',
  'farm',
  'smelter',
  'harbor',
  'library',
  'chapel',
]
export const isImprovement = (building: Building) => IMPROVEMENTS.includes(building)

/** Chaque exemplaire déjà bâti d'une même sorte renchérit le suivant de cette part. */
export const IMPROVEMENT_GROWTH = 0.25

/** Savoir : celui de la capitale, et celui de chaque niveau de bibliothèque. */
export const BASE_SCIENCE = 1
export const LIBRARY_SCIENCE = 2

/** Distance de la capitale, puis d'un bourg, à laquelle on bâtit sans avoir unifié la case. */
export const CAPITAL_GROUNDS = 3
export const BOROUGH_GROUNDS = 2

/** Rang qui ouvre la fondation des colonies : vicomte (deuxième unification du village). */
export const COLONY_RANK = 2

/** Cases unifiées autour de la capitale dès sa fondation. */
export const FOUNDING_GROUNDS = 2

/**
 * Rang de noblesse des règles des ères (le même que celui du Territoire, qui le calcule à
 * chaque unification) : baron puis vicomte par les deux unifications du village, puis comte
 * (1 bourg), marquis (2), duc (3), roi (5) et empereur (10).
 */
export function civRank(villageStage: number, boroughs: number): number {
  const fromBoroughs =
    boroughs >= 10
      ? 11
      : boroughs >= 5
        ? 6
        : boroughs >= 3
          ? 5
          : boroughs >= 2
            ? 4
            : boroughs >= 1
              ? 3
              : 0
  return Math.max(Math.min(villageStage, 2), fromBoroughs)
}

/** Aménagement : un bâtiment de production sur une case, à son niveau. */
export interface Improvement {
  building: Building
  level: number
}

/**
 * Cases où le joueur peut bâtir : celles qui entourent sa capitale (CAPITAL_GROUNDS) et
 * chacun de ses bourgs (BOROUGH_GROUNDS), et ses terres unifiées, où qu'elles soient.
 */
export function buildableTiles(
  home: Hex,
  unified: readonly string[],
  boroughs: readonly Hex[] = [],
): Set<string> {
  return new Set([
    ...hexesWithin(home, CAPITAL_GROUNDS).map(tileIdOf),
    ...boroughs.flatMap((b) => hexesWithin(b, BOROUGH_GROUNDS).map(tileIdOf)),
    ...unified,
  ])
}

/** Raison pour laquelle un aménagement ne peut pas être posé sur une case ; null s'il le peut. */
export function improvementError(
  building: Building,
  tileId: string,
  home: Hex,
  seed: MapSeed,
  occupied: ReadonlySet<string>,
  territory: ReadonlySet<string>,
): string | null {
  const hex = hexOf(tileId)
  if (!hex) return 'case inconnue'
  if (hexDistance(home, hex) === 0) return 'la case du village est celle du rempart'
  if (!territory.has(tileId)) return 'hors de votre territoire'
  if (occupied.has(tileId)) return 'un autre bâtiment occupe la case'
  const terrain = terrainOf(hex, seed)
  if (terrain === 'mountain') return 'pas sur la montagne'
  // Le port se bâtit sur l'eau, au bord de la côte ; tout autre bâtiment, à terre.
  if (building === 'harbor') {
    if (terrain !== 'water') return 'le port se bâtit sur l’eau de la côte'
    if (!neighbours(hex).some((n) => terrainOf(n, seed) !== 'water')) {
      return 'le port se bâtit au bord de la côte'
    }
    return null
  }
  if (terrain === 'water') return 'pas sur l’eau'
  return null
}

/** Coût d'un aménagement de ce niveau (1 : sa construction), selon les exemplaires bâtis. */
export function improvementCost(
  building: Building,
  level: number,
  copies: number,
  discount = 1,
  growth = 1.15,
  exponent = 1.4,
): Partial<Stock> {
  const factor =
    level ** exponent * growth ** (level - 1) * (1 + IMPROVEMENT_GROWTH * copies) * discount
  const cost: Partial<Stock> = {}
  for (const [resource, amount] of Object.entries(CATALOG[building].baseCost)) {
    cost[resource as keyof Stock] = Math.round((amount ?? 0) * factor)
  }
  return cost
}

/** Production d'un aménagement par minute, majorée par le terrain de sa case et autour. */
export function improvementOutput(
  improvement: Improvement,
  tileId: string,
  seed: MapSeed,
): { resource: keyof Stock | 'science' | 'piety'; amount: number } | null {
  const hex = hexOf(tileId)
  if (!hex) return null
  // Une ressource nourricière sur la case (poissons, crabes) majore l'aménagement.
  const special = specialOf(hex, seed)
  const bounty = special && SPECIAL_TEXTS[special].kind === 'bounty' ? BOUNTY_BONUS : 0
  const bonus = 1 + buildingBonus(improvement.building, hex, seed) + bounty
  if (improvement.building === 'library') {
    return { resource: 'science', amount: LIBRARY_SCIENCE * improvement.level * bonus }
  }
  if (improvement.building === 'chapel') {
    return { resource: 'piety', amount: CHAPEL_PIETY * improvement.level * bonus }
  }
  const { produces, perMinute } = CATALOG[improvement.building]
  return produces ? { resource: produces, amount: perMinute * improvement.level * bonus } : null
}
