/**
 * Ressources spéciales de la carte (règles des ères), en TypeScript pur : certaines cases
 * portent une ressource stratégique ou de luxe. Un aménagement bâti sur la case l'exploite.
 * Les stratégiques ouvrent des unités ; chaque luxe différent majore la production.
 */
import type { Unit } from './catalog'
import { type Hex, isContinental, type MapSeed, neighbours, type Terrain, terrainOf } from './world'

export const SPECIALS = [
  'horses',
  'copper',
  'saltpeter',
  'spices',
  'wine',
  'silk',
  'gems',
  'fish',
  'crabs',
  'pearls',
  'whales',
] as const
export type Special = (typeof SPECIALS)[number]

/**
 * Sortes de ressources : stratégique (ouvre des unités), de luxe (majore toute la
 * production), ou nourricière (majore la production de l'aménagement de sa case).
 */
export type SpecialKind = 'strategic' | 'luxury' | 'bounty'

export const SPECIAL_TEXTS: Record<Special, { name: string; kind: SpecialKind }> = {
  horses: { name: 'Chevaux', kind: 'strategic' },
  copper: { name: 'Cuivre', kind: 'strategic' },
  saltpeter: { name: 'Salpêtre', kind: 'strategic' },
  spices: { name: 'Épices', kind: 'luxury' },
  wine: { name: 'Vin', kind: 'luxury' },
  silk: { name: 'Soie', kind: 'luxury' },
  gems: { name: 'Pierres précieuses', kind: 'luxury' },
  // Ressources marines, sur l'eau de la côte : un port les exploite.
  fish: { name: 'Poissons', kind: 'bounty' },
  crabs: { name: 'Crabes', kind: 'bounty' },
  pearls: { name: 'Perles', kind: 'luxury' },
  whales: { name: 'Baleines', kind: 'luxury' },
}

/** Terrains où chaque ressource se trouve. */
const SPECIAL_TERRAINS: Record<Special, readonly Terrain[]> = {
  horses: ['plains', 'fields'],
  copper: ['hills'],
  saltpeter: ['hills', 'plains'],
  spices: ['fields'],
  wine: ['plains', 'hills'],
  silk: ['forest'],
  gems: ['goldvein', 'hills'],
  fish: ['water'],
  crabs: ['water'],
  pearls: ['water'],
  whales: ['water'],
}

/** Unités qui demandent une ressource stratégique exploitée. */
export const UNIT_SPECIALS: Partial<Record<Unit, Special>> = {
  knight: 'horses',
  warlord: 'horses',
  champion: 'copper',
  guardian: 'copper',
  warship: 'saltpeter',
}

/** Chaque ressource de luxe différente exploitée majore la production de cette part. */
export const LUXURY_BONUS = 0.04

/** Une ressource nourricière majore de cette part la production de l'aménagement de sa case. */
export const BOUNTY_BONUS = 0.5

/** Part des cases d'eau côtière qui portent une ressource marine. */
const SEA_SHARE = 0.16

/** Part des cases à terre qui portent une ressource. */
const SPECIAL_SHARE = 0.11

/** Empreinte d'une case, stable pour une graine donnée. */
function hash(x: number, y: number, seed: number) {
  let h = (Math.imul(x + 1, 0x27d4eb2d) ^ Math.imul(y + 1, 0x165667b1) ^ seed) >>> 0
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0
  return (h ^ (h >>> 16)) >>> 0
}

/** Ressource spéciale d'une case ; null sans ressource, ou sur une carte ancienne. */
export function specialOf(hex: Hex, seed: MapSeed): Special | null {
  if (!isContinental(seed)) return null
  const h = hash(hex.x, hex.y, seed)
  const terrain = terrainOf(hex, seed)
  // En mer, seule l'eau de la côte porte une ressource, que le port exploite.
  if (terrain === 'water') {
    if ((h % 1000) / 1000 >= SEA_SHARE) return null
    if (!neighbours(hex).some((n) => terrainOf(n, seed) !== 'water')) return null
  } else if ((h % 1000) / 1000 >= SPECIAL_SHARE) return null
  const fitting = SPECIALS.filter((s) => SPECIAL_TERRAINS[s].includes(terrain))
  if (fitting.length === 0) return null
  return fitting[Math.floor(h / 1000) % fitting.length] ?? null
}
