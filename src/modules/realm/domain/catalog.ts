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
  'harbor',
  'library',
  'chapel',
] as const
export type Building = (typeof BUILDINGS)[number]

/** Niveau de chaque bâtiment (0 : non construit). */
export type Levels = Record<Building, number>

/** Niveau maximal d'un bâtiment : une partie se joue sur vingt niveaux. */
export const MAX_LEVEL = 20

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
  sawmill: { produces: 'wood', perMinute: 15, baseCost: { wood: 40, stone: 20 } },
  quarry: { produces: 'stone', perMinute: 10, baseCost: { wood: 60, stone: 10 } },
  mine: { produces: 'gold', perMinute: 4, baseCost: { wood: 80, stone: 60 } },
  forge: { produces: null, perMinute: 0, baseCost: { wood: 120, stone: 200 } },
  farm: { produces: 'food', perMinute: 12, baseCost: { wood: 50, stone: 20 } },
  smelter: { produces: 'iron', perMinute: 5, baseCost: { wood: 90, stone: 60 } },
  barracks: { produces: null, perMinute: 0, baseCost: { wood: 100, stone: 80, food: 40 } },
  wall: { produces: null, perMinute: 0, baseCost: { wood: 40, stone: 150 } },
  // Le port, sur la côte : il pêche, et ouvre les chantiers des navires.
  harbor: { produces: 'food', perMinute: 8, baseCost: { wood: 150, stone: 60 } },
  // La bibliothèque produit du Savoir (règles Civ) : il fait passer les ères.
  library: { produces: null, perMinute: 0, baseCost: { wood: 120, stone: 100 } },
  // La chapelle produit de la piété (règles féodales des nouvelles parties).
  chapel: { produces: null, perMinute: 0, baseCost: { wood: 100, stone: 140, gold: 20 } },
}

/**
 * Règle de coût : coût de base × (niveau + 1) ^ COST_EXPONENT × COST_GROWTH ^ niveau.
 * Le terme exponentiel l'emporte peu à peu sur la production, linéaire : les premiers
 * niveaux s'enchaînent en quelques minutes. Une capitale qui ne fait que bâtir monte ses
 * bâtiments de production au niveau 10 en une quinzaine d'heures, et au niveau 20 en quatre
 * à cinq jours : une partie de 14 jours laisse le temps de la guerre et des colonies.
 */
export const COST_EXPONENT = 1.4
export const COST_GROWTH = 1.15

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
  harbor: 0,
  library: 0,
  chapel: 0,
}

// ---------------------------------------------------------------------------
// Armée
// ---------------------------------------------------------------------------

/** Unités que la caserne sait entraîner, de la plus modeste à la plus prestigieuse. */
export const UNITS = [
  'soldier',
  'spearman',
  'archer',
  'berserker',
  'knight',
  'guardian',
  'sapper',
  'champion',
  'warlord',
  'settler',
  'transport',
  'warship',
] as const
export type Unit = (typeof UNITS)[number]

/** Nombre d'unités de chaque sorte. */
export type Army = Record<Unit, number>

/**
 * Objets forgés qui équipent les unités d'élite. Ce sont les recettes de la Forge : le
 * Village ne connaît que leur nom, et en demande le retrait à la Forge par un message.
 */
export const EQUIPMENT = ['axe', 'pickaxe', 'shield', 'sword', 'crown'] as const
export type Equipment = (typeof EQUIPMENT)[number]

/**
 * Caractéristiques de chaque unité : coût, durée d'entraînement d'une unité à la caserne
 * de niveau 1, attaque, défense, charge emportée au pillage, durée de marche par case de la
 * carte, niveau de caserne requis et, pour une unité d'élite, l'objet forgé qui l'équipe
 * (un objet par unité, consommé à l'entraînement).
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
    /** Navires : niveau de port requis. */
    harbor?: number
    equipment: Equipment | null
  }
> = {
  soldier: {
    cost: { food: 20, wood: 10, iron: 5 },
    trainMs: 12_000,
    attack: 10,
    defense: 12,
    carry: 15,
    msPerTile: 6_000,
    barracks: 1,
    equipment: null,
  },
  spearman: {
    cost: { food: 15, wood: 25 },
    trainMs: 11_000,
    attack: 5,
    defense: 18,
    carry: 5,
    msPerTile: 6_500,
    barracks: 2,
    equipment: null,
  },
  archer: {
    cost: { food: 25, wood: 25, iron: 5 },
    trainMs: 18_000,
    attack: 14,
    defense: 8,
    carry: 10,
    msPerTile: 6_000,
    barracks: 3,
    equipment: null,
  },
  berserker: {
    cost: { food: 30, iron: 10 },
    trainMs: 18_000,
    attack: 24,
    defense: 4,
    carry: 10,
    msPerTile: 5_000,
    barracks: 4,
    equipment: 'axe',
  },
  knight: {
    cost: { food: 40, iron: 25, gold: 15 },
    trainMs: 36_000,
    attack: 28,
    defense: 22,
    carry: 40,
    msPerTile: 3_000,
    barracks: 6,
    equipment: null,
  },
  guardian: {
    cost: { food: 35, iron: 20 },
    trainMs: 27_000,
    attack: 8,
    defense: 45,
    carry: 5,
    msPerTile: 7_000,
    barracks: 5,
    equipment: 'shield',
  },
  sapper: {
    cost: { food: 25, wood: 20, iron: 10 },
    trainMs: 24_000,
    attack: 6,
    defense: 6,
    carry: 30,
    msPerTile: 7_000,
    barracks: 5,
    equipment: 'pickaxe',
  },
  champion: {
    cost: { food: 50, iron: 30, gold: 20 },
    trainMs: 45_000,
    attack: 55,
    defense: 35,
    carry: 30,
    msPerTile: 4_000,
    barracks: 8,
    equipment: 'sword',
  },
  warlord: {
    cost: { food: 200, iron: 100, gold: 200 },
    trainMs: 180_000,
    attack: 40,
    defense: 40,
    carry: 0,
    msPerTile: 4_000,
    barracks: 10,
    equipment: 'crown',
  },
  // Colon : il ne combat pas, et ne sert qu'à fonder une colonie loin du territoire du
  // village. Coûteux et tardif, il empêche un joueur de s'étendre sur toute la carte d'un coup.
  settler: {
    cost: { food: 1200, wood: 1000, stone: 1000, gold: 400, iron: 250 },
    trainMs: 300_000,
    attack: 0,
    defense: 2,
    carry: 0,
    msPerTile: 9_000,
    barracks: 6,
    equipment: null,
  },
  // Marine : le navire de transport porte les troupes sur l'eau ; le navire de guerre livre
  // les batailles navales, et tient la mer.
  transport: {
    cost: { wood: 300, food: 60, iron: 40 },
    trainMs: 54_000,
    attack: 2,
    defense: 10,
    carry: 100,
    msPerTile: 3_500,
    barracks: 4,
    harbor: 1,
    equipment: null,
  },
  warship: {
    cost: { wood: 500, iron: 150, gold: 60 },
    trainMs: 90_000,
    attack: 35,
    defense: 30,
    carry: 20,
    msPerTile: 3_500,
    barracks: 7,
    harbor: 3,
    equipment: null,
  },
}

/** Navires, et nombre d'unités à terre que chacun porte sur l'eau. */
export const SHIP_CAPACITY: Partial<Record<Unit, number>> = { transport: 20, warship: 5 }

/**
 * Écart minimal, en cases, entre la colonie d'un colon et tout lieu ou toute terre d'un autre
 * joueur : un colon ne s'installe pas chez ses voisins.
 */
export const SETTLE_CLEARANCE = 3

/**
 * Seigneur de guerre : chacun renforce de WARLORD_AURA l'attaque de l'armée qu'il mène, et la
 * défense du village où il se trouve ; au plus WARLORD_MAX d'entre eux comptent.
 */
export const WARLORD_AURA = 0.1
export const WARLORD_MAX = 3

/**
 * Sapeurs : il en faut dix pour abattre un niveau du rempart attaqué, et ils n'en abattent
 * jamais plus de la moitié.
 */
export const SAPPERS_PER_WALL_LEVEL = 10

/** Conquête d'un bourg : sa garnison défend avec une force multipliée d'autant. */
export const CONQUEST_DEFENSE_FACTOR = 2

/**
 * Conquête d'un village principal : toute l'armée du défenseur le défend, et les défenses du
 * village (milice et rempart) comptent d'autant de fois.
 */
export const VILLAGE_CONQUEST_FORTIFICATION = 10
export const SAPPER_MAX_WALL_SHARE = 0.5

/** Nombre maximal d'unités entraînées par une même commande. */
export const MAX_BATCH = 500

/** Or payé par minute d'entraînement épargnée : l'achat immédiat, ou la fin d'un lot en cours. */
export const GOLD_PER_TRAINING_MINUTE = 6

/**
 * Chaque achat en or d'une sorte d'unité (achat immédiat, ou lot de la file terminé en or)
 * renchérit le suivant de la même sorte : le prix en or est multiplié par ce facteur à
 * chaque usage.
 */
export const INSTANT_PRICE_GROWTH = 1.2

/** Réduction de la durée d'entraînement par niveau de caserne au-delà du premier. */
export const BARRACKS_SPEEDUP = 0.1

/** Défense de la milice d'un village, et défense ajoutée par niveau de rempart. */
export const MILITIA_DEFENSE = 40
export const WALL_DEFENSE = 15
/** Bonus de défense des unités, par niveau de rempart (5 %). */
export const WALL_BONUS = 0.05

/** Part maximale de chaque ressource du défenseur emportée par un pillage. */
export const LOOT_SHARE = 0.3

/** Durée minimale d'un trajet, quelle que soit la distance. */
export const MIN_TRAVEL_MS = 20_000

/**
 * Côté de la carte du royaume, en cases : celui des cartes de continents. Les cartes plus
 * anciennes, de LEGACY_MAP_SIZE cases de côté, sont bordées d'eau au-delà.
 */
export const MAP_SIZE = 64

/** Tailles de carte, au choix à la création d'une partie (côté en cases). */
export const MAP_SIZES = { small: 48, normal: 64, large: 80, huge: 96 } as const
export type MapSizeName = keyof typeof MAP_SIZES
/** Plus grand côté possible d'une carte. */
export const MAX_MAP_SIZE = 96
export const LEGACY_MAP_SIZE = 40

/** Nombre de rapports de bataille conservés dans la vue d'un village. */
export const REPORTS_KEPT = 12

// ---------------------------------------------------------------------------
// Apparence du village
// ---------------------------------------------------------------------------

/** Couleurs de bannière : elles marquent aussi le village et ses cases sur la carte. */
export const BANNER_COLORS = {
  crimson: '#c8323c',
  azure: '#3d7cf0',
  emerald: '#2f9e5a',
  gold: '#e2a94f',
  violet: '#8e5bd8',
  ember: '#ef7a54',
  ivory: '#e9e1cc',
  night: '#2b3550',
  pink: '#e86fae',
} as const
export type BannerColor = keyof typeof BANNER_COLORS

/** Couleurs des toits du village. */
export const ROOF_COLORS = {
  red: '#ec5b4d',
  blue: '#4d8ff0',
  slate: '#6b7489',
  green: '#4fa96a',
  purple: '#9b6bd8',
  ochre: '#d99a3d',
  pink: '#ec7fb5',
} as const
export type RoofColor = keyof typeof ROOF_COLORS

/**
 * Blasons, affichés sur la bannière du village et sur la carte : chacun nomme l'icône du jeu
 * qui le dessine : une silhouette héraldique de game-icons.net (src/ui/heraldry.ts).
 */
export const EMBLEMS = {
  castle: 'gi-castle',
  fortress: 'gi-fortress',
  lion: 'gi-lion',
  sabertooth: 'gi-sabertooth',
  cat: 'gi-cat',
  wolf: 'gi-wolf',
  howl: 'gi-howl',
  direwolf: 'gi-direwolf',
  dragon: 'gi-dragon',
  wyvern: 'gi-wyvern',
  eagle: 'gi-eagle',
  raptor: 'gi-raptor',
  tree: 'gi-oak',
  grove: 'gi-grove',
  branch: 'gi-branch',
  sun: 'gi-sun',
  star: 'gi-star',
  rays: 'gi-rays',
  moon: 'gi-moon',
  eclipse: 'gi-eclipse',
} as const
export type Emblem = keyof typeof EMBLEMS

/** Saison de l'île du village : elle change la couleur de l'herbe et des arbres. */
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const
export type Season = (typeof SEASONS)[number]

/** Longueur maximale de la devise du village. */
export const MOTTO_MAX = 40

/** Apparence choisie par le joueur pour son village. */
export interface VillageStyle {
  banner: BannerColor
  roof: RoofColor
  /**
   * Couleur secondaire : les toits qui ne prennent pas la couleur principale (tours du donjon,
   * forge, caserne). Absente d'une apparence enregistrée avant son ajout : bleue alors.
   */
  roof2?: RoofColor
  emblem: Emblem
  season: Season
  motto: string
}

/** Apparence d'un village que son joueur n'a pas encore personnalisé. */
export const DEFAULT_STYLE: VillageStyle = {
  banner: 'gold',
  roof: 'red',
  roof2: 'blue',
  emblem: 'castle',
  season: 'spring',
  motto: '',
}

/**
 * Blason tiré au sort pour un nouveau seigneur : sa couleur, son emblème et ses toits. Les
 * seigneurs se distinguent ainsi sur la carte dès leur arrivée ; chacun le change ensuite à
 * son gré. rand rend un nombre de [0, 1).
 */
export function randomStyle(rand: () => number): VillageStyle {
  const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)] as T
  const roofs = Object.keys(ROOF_COLORS) as RoofColor[]
  const roof = pick(roofs)
  return {
    ...DEFAULT_STYLE,
    banner: pick(Object.keys(BANNER_COLORS) as BannerColor[]),
    emblem: pick(Object.keys(EMBLEMS) as Emblem[]),
    roof,
    roof2: pick(roofs.filter((r) => r !== roof)),
  }
}

/**
 * Colonies : villages secondaires, fondés sur une case tenue. Elles bâtissent les bâtiments
 * de production du village principal, en proportion de celui-ci : chaque bâtiment d'une
 * colonie plafonne à la moitié du niveau du même bâtiment au village principal.
 */
export const COLONY_BUILDINGS = ['sawmill', 'quarry', 'mine', 'farm', 'smelter'] as const
export type ColonyBuilding = (typeof COLONY_BUILDINGS)[number]

/** Nombre maximal de colonies d'un joueur. */

/** Coût de la première colonie ; chaque colonie suivante coûte COLONY_COST_GROWTH fois plus. */
export const COLONY_BASE_COST: Partial<Stock> = {
  wood: 1500,
  stone: 1500,
  food: 1000,
  gold: 300,
  iron: 200,
}
export const COLONY_COST_GROWTH = 1.4

/**
 * Or payé par unité de ressource manquante, quand l'or complète le coût d'une colonie : la
 * valeur de la ressource au regard de sa production, majorée de moitié.
 */
export const GOLD_EXCHANGE: Record<'wood' | 'stone' | 'food' | 'iron', number> = {
  wood: 0.3,
  stone: 0.5,
  food: 0.4,
  iron: 1,
}

/** Part du niveau du village principal qu'un bâtiment de colonie peut atteindre. */
export const COLONY_LEVEL_RATIO = 0.5

// ---------------------------------------------------------------------------
// Décisions du village : ouvertes après l'unification de son territoire
// ---------------------------------------------------------------------------

/** Décisions que le Village prend lui-même (les autres appartiennent au Territoire). */
export const VILLAGE_DECISIONS = [
  'tax',
  'levy',
  'feast',
  'alms',
  'pilgrimage',
  'castle',
  'ducal_levy',
  'coronation',
  'imperial_reform',
  'grand_project',
  'holy_city',
] as const
export type VillageDecision = (typeof VILLAGE_DECISIONS)[number]

/**
 * Rang de noblesse (nombre d'unifications) qu'ouvre chaque décision, en plus de l'unification
 * du village : lever l'impôt demande le titre de comte (rang 3).
 */
export const DECISION_RANKS: Partial<Record<VillageDecision, number>> = {
  tax: 3,
  castle: 1,
  ducal_levy: 5,
  coronation: 6,
  imperial_reform: 11,
}

/** Décisions des règles féodales (nouvelles parties). */
export const FEUDAL_DECISIONS: readonly VillageDecision[] = [
  'alms',
  'pilgrimage',
  'castle',
  'ducal_levy',
  'coronation',
  'imperial_reform',
  'grand_project',
  'holy_city',
]

/** Décisions qui ne se prennent qu'une fois. */
export const ONCE_DECISIONS: readonly VillageDecision[] = [
  'castle',
  'coronation',
  'imperial_reform',
  'grand_project',
  'holy_city',
]

/** Grand Projet (victoire scientifique) : à la dernière ère, contre du Savoir et des ressources. */
export const GRAND_PROJECT_SCIENCE = 30_000
export const GRAND_PROJECT_COST: Partial<Stock> = {
  wood: 120_000,
  stone: 100_000,
  iron: 60_000,
  gold: 60_000,
}
/** Sainte Cité (victoire religieuse) : la piété requise, et ce qu'en coûte la fondation. */
export const HOLY_CITY_PIETY = 3_000
export const HOLY_CITY_COST = 1_000
export const HOLY_CITY_GOLD = 5_000

/** Délai avant de pouvoir reprendre chaque décision. */
export const DECISION_COOLDOWN_MS: Record<VillageDecision, number> = {
  tax: 12 * 3_600_000,
  levy: 24 * 3_600_000,
  feast: 24 * 3_600_000,
  alms: 12 * 3_600_000,
  pilgrimage: 48 * 3_600_000,
  castle: 0,
  ducal_levy: 48 * 3_600_000,
  coronation: 0,
  imperial_reform: 0,
  grand_project: 0,
  holy_city: 0,
}

/** Lever l'impôt : or levé par terre unifiée. */
export const TAX_GOLD_PER_LAND = 25

/** Lever le ban : fantassins levés par terre unifiée, et nourriture pour chacun. */
export const LEVY_SOLDIERS_PER_LAND = 1
export const LEVY_FOOD_PER_SOLDIER = 20

/** Grand festin : son coût, le bonus de production qu'il donne, et sa durée. */
export const FEAST_COST: Partial<Stock> = { food: 2000, gold: 500 }
export const FEAST_BONUS = 0.25

/** Traité de commerce : chacun majore de 5 % la production des deux seigneurs. */
export const TRADE_BONUS = 0.05

/**
 * Merveille : l'œuvre d'une partie, qui donne la victoire de Prospérité. Elle demande une
 * capitale développée (chaque bâtiment de production au niveau requis) et un coût immense.
 */
export const WONDER_COST: Stock = {
  wood: 180_000,
  stone: 150_000,
  gold: 80_000,
  food: 120_000,
  iron: 80_000,
}
export const WONDER_LEVEL = 12
export const WONDER_BUILDINGS = ['sawmill', 'quarry', 'mine', 'farm', 'smelter'] as const

/** Parjure : les décisions coûtent moitié plus, et l'impôt rapporte moitié moins. */
export const PERJURY_SURCHARGE = 1.5

/** Alliance défensive ou complète : chaque allié majore de 15 % la défense du village. */
export const ALLY_DEFENSE_BONUS = 0.15
export const FEAST_MS = 2 * 3_600_000

// ---------------------------------------------------------------------------
// Modes de vie, à la manière de CK3 : choisis à l'entrée dans une partie
// ---------------------------------------------------------------------------

export const LIFESTYLES = ['martial', 'stewardship', 'diplomacy', 'intrigue', 'learning'] as const
export type Lifestyle = (typeof LIFESTYLES)[number]
