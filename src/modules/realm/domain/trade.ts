/**
 * Routes commerciales, à la manière de Civilization IV, en TypeScript pur : chaque ville a
 * des créneaux de routes, qui se remplissent d'eux-mêmes avec les villes les plus rentables.
 * Une ville étrangère rapporte davantage, si son seigneur ouvre ses frontières (commerce,
 * passage, alliance, vassalité) ; une route d'outre-mer, d'un continent à l'autre entre deux
 * ports, davantage encore.
 */
import {
  hexDistance,
  hexOf,
  type MapSeed,
  mapSizeOf,
  neighbours,
  terrainOf,
  tileIdOf,
} from './world'

/** Ville d'un seigneur, telle que le commerce la voit. */
export interface TradeCity {
  seat: string
  site: string
  name: string
  capital: boolean
  /** Un port est bâti à côté : la ville commerce par la mer. */
  coastal: boolean
  /** Créneaux de routes. */
  slots: number
}

/** Route d'une ville du seigneur vers une ville partenaire, et l'or qu'elle rapporte. */
export interface TradeRoute {
  from: string
  fromName: string
  to: string
  toName: string
  partner: string
  /** Or par minute. */
  gold: number
  foreign: boolean
  overseas: boolean
}

/** Or par minute d'une route, avant ses majorations, et chacune d'elles. */
export const TRADE_BASE = 0.6
export const TRADE_DISTANCE = 8
export const TRADE_FOREIGN = 2
export const TRADE_OVERSEAS = 1.5
export const TRADE_CAPITAL = 1.5

/** Créneaux d'une ville : un, plus un avec un port, puis à la Renaissance et à l'ère industrielle. */
export function tradeSlots(coastal: boolean, era: number) {
  return 1 + (coastal ? 1 : 0) + (era >= 3 ? 1 : 0) + (era >= 4 ? 1 : 0)
}

const continents = new Map<MapSeed, Map<string, number>>()

/** Continent de chaque case de terre : les terres reliées entre elles en forment un. */
export function continentsOf(seed: MapSeed): Map<string, number> {
  let found = continents.get(seed)
  if (found) return found
  found = new Map()
  const size = mapSizeOf(seed)
  let next = 0
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const id = tileIdOf({ x, y })
      if (found.has(id) || terrainOf({ x, y }, seed) === 'water') continue
      const queue = [{ x, y }]
      found.set(id, next)
      while (queue.length > 0) {
        const hex = queue.pop() as { x: number; y: number }
        for (const n of neighbours(hex)) {
          const key = tileIdOf(n)
          if (n.x >= size || n.y >= size || found.has(key)) continue
          if (terrainOf(n, seed) === 'water') continue
          found.set(key, next)
          queue.push(n)
        }
      }
      next++
    }
  }
  continents.set(seed, found)
  return found
}

/**
 * Routes de chaque seigneur : chaque ville remplit ses créneaux avec les villes les plus
 * rentables (jamais deux fois la même). open dit si deux seigneurs commercent entre eux.
 */
export function tradeRoutes(
  cities: readonly TradeCity[],
  open: (a: string, b: string) => boolean,
  seed: MapSeed,
): Record<string, TradeRoute[]> {
  const land = continentsOf(seed)
  const result: Record<string, TradeRoute[]> = {}
  for (const city of cities) {
    const at = hexOf(city.site)
    if (!at) continue
    const candidates: TradeRoute[] = []
    for (const other of cities) {
      if (other.site === city.site) continue
      const there = hexOf(other.site)
      if (!there) continue
      const foreign = other.seat !== city.seat
      if (foreign && !open(city.seat, other.seat)) continue
      const overseas = land.get(city.site) !== land.get(other.site)
      // D'un continent à l'autre, il faut un port à chaque bout.
      if (overseas && !(city.coastal && other.coastal)) continue
      const distance = hexDistance(at, there)
      const gold =
        TRADE_BASE *
        (1 + distance / TRADE_DISTANCE) *
        (other.capital ? TRADE_CAPITAL : 1) *
        (foreign ? TRADE_FOREIGN : 1) *
        (overseas ? TRADE_OVERSEAS : 1)
      candidates.push({
        from: city.site,
        fromName: city.name,
        to: other.site,
        toName: other.name,
        partner: other.seat,
        gold: Math.round(gold * 100) / 100,
        foreign,
        overseas,
      })
    }
    candidates.sort((a, b) => b.gold - a.gold || a.to.localeCompare(b.to))
    const chosen = candidates.slice(0, city.slots)
    result[city.seat] = [...(result[city.seat] ?? []), ...chosen]
  }
  return result
}
