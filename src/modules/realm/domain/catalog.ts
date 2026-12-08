/**
 * Contenu du Village : ressources, bâtiments, unités et valeurs d'équilibrage.
 * Ce fichier ne contient que des données. Les règles qui les utilisent
 * se trouvent dans village.ts et war.ts : rééquilibrer le jeu ne demande de modifier qu'ici.
 */

/** Ressources du jeu. « as const » permet d'en déduire un type union. */
export const RESOURCES = ['wood', 'stone', 'gold', 'food', 'iron'] as const
export type Resource = (typeof RESOURCES)[number]

/** Quantité de chaque ressource. */
export type Stock = Record<Resource, number>

/** Bâtiments du village. */
export const BUILDINGS = [
  'sawmill',
  'quarry',
  'mine',
  'forge',
  'farm',
  'smelter',
  'barracks',
  'wall',
] as const
export type Building = (typeof BUILDINGS)[number]

/** Niveau de chaque bâtiment (0 : non construit). */
export type Levels = Record<Building, number>

/** Niveau maximal d'un bâtiment. */
export const MAX_LEVEL = 100

/**
 * Pour chaque bâtiment : la ressource produite, la production par minute
 * et par niveau, et le coût de la première amélioration.
 * La forge ne produit aucune ressource : son niveau fixe la capacité de l'atelier
 * du module Forge, qui le lit dans les événements du Village. La caserne et le rempart
 * ne produisent rien non plus : la caserne permet de recruter des unités et accélère leur
 * entraînement, le rempart renforce la défense du village.
 */
export const CATALOG: Record<
  Building,
  { produces: Resource | null; perMinute: number; baseCost: Partial<Stock> }
> = {
  sawmill: { produces: 'wood', perMinute: 10, baseCost: { wood: 40, stone: 20 } },
  quarry: { produces: 'stone', perMinute: 6, baseCost: { wood: 60, stone: 10 } },
  mine: { produces: 'gold', perMinute: 2, baseCost: { wood: 80, stone: 60 } },
  forge: { produces: null, perMinute: 0, baseCost: { wood: 120, stone: 200 } },
  farm: { produces: 'food', perMinute: 8, baseCost: { wood: 50, stone: 20 } },
  smelter: { produces: 'iron', perMinute: 3, baseCost: { wood: 90, stone: 60 } },
  barracks: { produces: null, perMinute: 0, baseCost: { wood: 100, stone: 80, food: 40 } },
  wall: { produces: null, perMinute: 0, baseCost: { wood: 40, stone: 150 } },
}

/**
 * Règle de coût : coût de base × (niveau + 1) ^ COST_EXPONENT × COST_GROWTH ^ niveau.
 * Le terme exponentiel l'emporte peu à peu sur la production, linéaire : les premiers
 * niveaux s'enchaînent en quelques minutes, le niveau 50 se gagne en plusieurs heures,
 * et le niveau 100 reste un objectif de longue haleine.
 */
export const COST_EXPONENT = 1.5
export const COST_GROWTH = 1.05

/**
 * Stock et niveaux d'un village au moment de sa fondation. Les bâtiments ajoutés après les
 * premiers villages partent du niveau 0 : un village déjà fondé ne reçoit ainsi aucune
 * production rétroactive lorsque ses événements sont rejoués.
 */
export const STARTING_STOCK: Stock = { wood: 100, stone: 50, gold: 0, food: 0, iron: 0 }
export const STARTING_LEVELS: Levels = {
  sawmill: 1,
  quarry: 1,
  mine: 0,
  forge: 0,
  farm: 0,
  smelter: 0,
  barracks: 0,
  wall: 0,
}

// ---------------------------------------------------------------------------
// Armée
// ---------------------------------------------------------------------------

/** Unités que la caserne sait entraîner. */
export const UNITS = ['soldier', 'archer', 'knight'] as const
export type Unit = (typeof UNITS)[number]

/** Nombre d'unités de chaque sorte. */
export type Army = Record<Unit, number>

/**
 * Caractéristiques de chaque unité : coût, durée d'entraînement d'une unité à la caserne
 * de niveau 1, attaque, défense, charge emportée au pillage, durée de marche par case de la
 * carte, et niveau de caserne requis.
 */
export const UNIT_CATALOG: Record<
  Unit,
  {
    cost: Partial<Stock>
    trainMs: number
    attack: number
    defense: number
    carry: number
    msPerTile: number
    barracks: number
  }
> = {
  soldier: {
    cost: { food: 20, wood: 10, iron: 5 },
    trainMs: 20_000,
    attack: 10,
    defense: 12,
    carry: 15,
    msPerTile: 6_000,
    barracks: 1,
  },
  archer: {
    cost: { food: 25, wood: 25, iron: 5 },
    trainMs: 30_000,
    attack: 14,
    defense: 8,
    carry: 10,
    msPerTile: 6_000,
    barracks: 3,
  },
  knight: {
    cost: { food: 40, iron: 25, gold: 15 },
    trainMs: 60_000,
    attack: 28,
    defense: 22,
    carry: 40,
    msPerTile: 3_000,
    barracks: 6,
  },
}

/** Nombre maximal d'unités entraînées par une même commande. */
export const MAX_BATCH = 500

/** Réduction de la durée d'entraînement par niveau de caserne au-delà du premier. */
export const BARRACKS_SPEEDUP = 0.08

/** Défense de la milice d'un village, et défense ajoutée par niveau de rempart. */
export const MILITIA_DEFENSE = 40
export const WALL_DEFENSE = 15
/** Bonus de défense des unités, par niveau de rempart (5 %). */
export const WALL_BONUS = 0.05

/** Part maximale de chaque ressource du défenseur emportée par un pillage. */
export const LOOT_SHARE = 0.3

/** Durée minimale d'un trajet, quelle que soit la distance. */
export const MIN_TRAVEL_MS = 20_000

/** Côté de la carte du royaume, en cases. */
export const MAP_SIZE = 40

/** Nombre de rapports de bataille conservés dans la vue d'un village. */
export const REPORTS_KEPT = 12
