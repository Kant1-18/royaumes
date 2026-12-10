/**
 * Règles de la guerre, en TypeScript pur : position des villages sur la carte, durée des
 * trajets et issue d'une bataille. Aucune de ces fonctions ne dépend du hasard : rejouer
 * les mêmes données donne toujours le même résultat.
 */
import {
  type Army,
  LEGACY_MAP_SIZE,
  LOOT_SHARE,
  MILITIA_DEFENSE,
  MIN_TRAVEL_MS,
  RESOURCES,
  type Resource,
  SAPPER_MAX_WALL_SHARE,
  SAPPERS_PER_WALL_LEVEL,
  SHIP_CAPACITY,
  type Stock,
  UNIT_CATALOG,
  UNITS,
  type Unit,
  WALL_BONUS,
  WALL_DEFENSE,
  WARLORD_AURA,
  WARLORD_MAX,
} from './catalog'
import { type Hex, hexDistance } from './world'

/** Armée vide. */
export const NO_ARMY = Object.fromEntries(UNITS.map((unit) => [unit, 0])) as Army

/** Nombre total d'unités d'une armée. */
export const headcount = (army: Partial<Army>) =>
  UNITS.reduce((total, unit) => total + (army[unit] ?? 0), 0)

/** Ajoute (sign = 1) ou retire (sign = -1) des unités ; renvoie une nouvelle armée. */
export function addUnits(army: Army, units: Partial<Army>, sign: 1 | -1 = 1): Army {
  const result = { ...army }
  for (const unit of UNITS) {
    result[unit] = Math.max(0, (result[unit] ?? 0) + sign * (units[unit] ?? 0))
  }
  return result
}

/**
 * Position d'un village sur la carte, déduite de l'identifiant de son joueur : elle ne
 * change jamais, et n'a besoin d'être enregistrée nulle part. Le hachage FNV-1a répartit
 * les villages sur toute la carte.
 */
export function coordinatesOf(playerId: string): { x: number; y: number } {
  let hash = 0x811c9dc5
  for (let i = 0; i < playerId.length; i++) {
    hash ^= playerId.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  // Une marge d'une case garde les villages à l'intérieur du cadre de la carte.
  // La carte d'origine, sur laquelle ces villages ont été fondés, mesurait 40 cases de côté.
  const span = LEGACY_MAP_SIZE - 2
  return { x: 1 + (hash % span), y: 1 + ((hash >>> 16) % span) }
}

/** Distance entre deux villages, en cases. */
export const distanceBetween = (a: string, b: string) =>
  hexDistance(coordinatesOf(a), coordinatesOf(b))

/**
 * Durée d'un trajet entre deux cases : l'armée avance au pas de sa sorte d'unités la plus
 * lente, sans descendre sous la durée minimale.
 */
export function travelBetweenMs(units: Partial<Army>, from: Hex, to: Hex) {
  const slowest = Math.max(
    ...UNITS.filter((unit) => (units[unit] ?? 0) > 0).map((unit) => UNIT_CATALOG[unit].msPerTile),
    0,
  )
  return Math.max(MIN_TRAVEL_MS, Math.round(hexDistance(from, to) * slowest))
}

/**
 * Durée d'un pas d'une marche case par case : celle de la sorte d'unités la plus lente, la
 * marche entière ne descendant pas sous la durée minimale d'un trajet.
 */
export function marchStepMs(units: Partial<Army>, steps: number) {
  const slowest = Math.max(
    ...UNITS.filter((unit) => (units[unit] ?? 0) > 0).map((unit) => UNIT_CATALOG[unit].msPerTile),
    0,
  )
  return Math.max(slowest, Math.ceil(MIN_TRAVEL_MS / Math.max(1, steps)))
}

/** Durée d'un trajet d'un village à un autre. */
export const travelMs = (units: Partial<Army>, from: string, to: string) =>
  travelBetweenMs(units, coordinatesOf(from), coordinatesOf(to))

/** Bonus des seigneurs de guerre d'une armée : une part, ajoutée à 1. */
export const auraOf = (army: Partial<Army>) =>
  WARLORD_AURA * Math.min(WARLORD_MAX, army.warlord ?? 0)

/** Puissance d'attaque d'une armée, renforcée par ses seigneurs de guerre. */
export const attackOf = (army: Partial<Army>) =>
  UNITS.reduce((total, unit) => total + (army[unit] ?? 0) * UNIT_CATALOG[unit].attack, 0) *
  (1 + auraOf(army))

/**
 * Puissance de défense d'un village : ses unités, renforcées par le rempart et par ses
 * seigneurs de guerre, puis la milice et le rempart lui-même.
 */
export const defenseOf = (army: Partial<Army>, wall: number) =>
  UNITS.reduce((total, unit) => total + (army[unit] ?? 0) * UNIT_CATALOG[unit].defense, 0) *
    (1 + WALL_BONUS * wall + auraOf(army)) +
  MILITIA_DEFENSE +
  WALL_DEFENSE * wall

/**
 * Niveau du rempart qui résiste à une armée : ses sapeurs en abattent un niveau par dizaine,
 * jamais plus de la moitié.
 */
export const effectiveWall = (attackers: Partial<Army>, wall: number) =>
  wall -
  Math.min(
    Math.floor((attackers.sapper ?? 0) / SAPPERS_PER_WALL_LEVEL),
    Math.floor(wall * SAPPER_MAX_WALL_SHARE),
  )

/** Charge totale qu'une armée peut emporter. */
export const carryOf = (army: Partial<Army>) =>
  UNITS.reduce((total, unit) => total + (army[unit] ?? 0) * UNIT_CATALOG[unit].carry, 0)

/** Pertes d'une armée, pour une part de ses unités : arrondies à l'unité. */
function lossesOf(army: Partial<Army>, share: number): Army {
  const losses = { ...NO_ARMY }
  for (const unit of UNITS) losses[unit] = Math.round((army[unit] ?? 0) * Math.min(1, share))
  return losses
}

/** Issue d'une bataille, du point de vue de l'attaquant. */
export interface BattleOutcome {
  /** Vrai si l'attaquant l'emporte. */
  victory: boolean
  attackerLosses: Army
  defenderLosses: Army
  /** Ressources emportées par les survivants de l'attaquant. */
  loot: Partial<Stock>
}

/**
 * Bataille entre une armée d'attaque et un village. Le camp le plus fort l'emporte ; ses
 * pertes croissent avec la force de l'adversaire. Le vainqueur de l'attaque pille une part
 * du stock du défenseur, dans la limite de ce que ses survivants peuvent porter.
 */
export function fight(
  attackers: Partial<Army>,
  defenders: Army,
  wall: number,
  stock: Stock,
  /**
   * defenseFactor multiplie la défense ; fortify multiplie les seules défenses du village
   * (milice et rempart) ; sans pillage (plunder faux), rien n'est emporté. attackFactor
   * multiplie l'attaque, lootFactor la part pillée (modes de vie de l'attaquant).
   */
  {
    defenseFactor = 1,
    fortify = 1,
    plunder = true,
    attackFactor = 1,
    lootFactor = 1,
  }: {
    defenseFactor?: number
    fortify?: number
    plunder?: boolean
    attackFactor?: number
    lootFactor?: number
  } = {},
): BattleOutcome {
  const attack = attackOf(attackers) * attackFactor
  const standing = effectiveWall(attackers, wall)
  const defense =
    (defenseOf(defenders, standing) + (fortify - 1) * (MILITIA_DEFENSE + WALL_DEFENSE * standing)) *
    defenseFactor
  const victory = attack > defense
  const ratio = victory ? defense / attack : attack / defense
  // Le vaincu perd toutes ses unités ; le vainqueur une part d'autant plus grande que la
  // bataille était serrée.
  const winnerShare = ratio ** 1.5
  const attackerLosses = victory ? lossesOf(attackers, winnerShare) : lossesOf(attackers, 1)
  const defenderLosses = victory ? lossesOf(defenders, 1) : lossesOf(defenders, winnerShare)

  const loot: Partial<Stock> = {}
  if (victory && plunder) {
    const survivors = addUnits({ ...NO_ARMY, ...attackers }, attackerLosses, -1)
    const capacity = carryOf(survivors)
    const lootable = RESOURCES.map((resource) => ({
      resource,
      amount: Math.max(0, Math.floor(stock[resource] * Math.min(1, LOOT_SHARE * lootFactor))),
    }))
    const total = lootable.reduce((sum, { amount }) => sum + amount, 0)
    // Les survivants emportent tout ce qui est pillable s'ils le peuvent ; sinon, chaque
    // ressource dans la même proportion.
    const scale = total > capacity ? capacity / total : 1
    for (const { resource, amount } of lootable) {
      const taken = Math.floor(amount * scale)
      if (taken > 0) loot[resource as Resource] = taken
    }
  }
  return { victory, attackerLosses, defenderLosses, loot }
}

/** Unités manquantes pour former une armée ; objet vide si l'armée disponible suffit. */
export function missingUnits(available: Army, wanted: Partial<Army>): Partial<Army> {
  const missing: Partial<Army> = {}
  for (const unit of UNITS) {
    const lack = (wanted[unit] ?? 0) - (available[unit] ?? 0)
    if (lack > 0) missing[unit as Unit] = lack
  }
  return missing
}

/** Vrai pour un navire. */
export const isShip = (unit: Unit) => (SHIP_CAPACITY[unit] ?? 0) > 0

/** Places à bord des navires d'une armée, et nombre de ses unités à terre. */
export function fleetOf(army: Partial<Army>) {
  let berths = 0
  let ships = 0
  let landed = 0
  for (const unit of UNITS) {
    const count = army[unit] ?? 0
    if (isShip(unit)) {
      ships += count
      berths += count * (SHIP_CAPACITY[unit] ?? 0)
    } else landed += count
  }
  return { ships, berths, landed }
}

/**
 * Vrai si l'armée peut prendre la mer : elle compte des navires, qui portent toutes ses
 * unités à terre.
 */
export function isAfloat(army: Partial<Army>) {
  const { ships, berths, landed } = fleetOf(army)
  return ships > 0 && landed <= berths
}

/** Navires d'une armée, seuls à combattre sur l'eau. */
export const shipsOf = (army: Partial<Army>): Partial<Army> =>
  Object.fromEntries(UNITS.filter(isShip).map((unit) => [unit, army[unit] ?? 0]))
