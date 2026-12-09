import { describe, expect, it } from 'vitest'
import { titleOf } from '@/modules/territory/contracts'
import { decide, replay, type VillageState } from './village'
import { isAfloat } from './war'
import {
  CONTINENT_SEED_BASE,
  canEnter,
  type Hex,
  hexDistance,
  isClaimable,
  mapSizeOf,
  neighbours,
  SEA_YIELD,
  terrainOf,
  tileIdOf,
  villageSites,
  yieldOf,
} from './world'

const T0 = Date.UTC(2026, 0, 1)
const SEED = CONTINENT_SEED_BASE + 4242

describe('Cartes de continents', () => {
  it('borde la carte de mer, sépare les terres, et offre des emplacements de village', () => {
    expect(mapSizeOf(SEED)).toBe(64)
    expect(terrainOf({ x: 0, y: 30 }, SEED)).toBe('water')
    expect(terrainOf({ x: 63, y: 30 }, SEED)).toBe('water')
    let water = 0
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) if (terrainOf({ x, y }, SEED) === 'water') water++
    }
    expect(water / 4096).toBeGreaterThan(0.3)
    expect(water / 4096).toBeLessThan(0.7)
    expect(villageSites(SEED).length).toBeGreaterThan(200)
  })

  it("garde intactes les cartes d'avant : 40 cases, l'eau ni occupable ni productive", () => {
    expect(mapSizeOf(0)).toBe(40)
    expect(terrainOf({ x: 50, y: 10 }, 0)).toBe('water')
    const lake = findHex(0, (hex) => terrainOf(hex, 0) === 'water')
    expect(isClaimable(lake, 0)).toBe(false)
    expect(yieldOf(lake, 0)).toEqual({})
  })

  it('fait de la mer une case de pêche, qui ne se gagne qu’en flotte', () => {
    const sea = findHex(SEED, (hex) => terrainOf(hex, SEED) === 'water' && hex.x > 5)
    expect(yieldOf(sea, SEED)).toEqual(SEA_YIELD)
    expect(isClaimable(sea, SEED)).toBe(true)
    expect(canEnter(sea, 0, SEED)).toBe(false)
    expect(canEnter(sea, 0, SEED, true)).toBe(true)
  })
})

describe('Flottes', () => {
  it('prend la mer quand ses navires portent toutes les troupes', () => {
    expect(isAfloat({ soldier: 20 })).toBe(false)
    expect(isAfloat({ transport: 1, soldier: 20 })).toBe(true)
    expect(isAfloat({ transport: 1, soldier: 21 })).toBe(false)
    expect(isAfloat({ transport: 1, warship: 1, soldier: 25 })).toBe(true)
    expect(isAfloat({ warship: 3 })).toBe(true)
  })

  it('refuse une expédition en mer sans flotte, et l’accepte avec une flotte', () => {
    // Village côtier : une case de terre ferme voisine de la mer.
    const home = findHex(
      SEED,
      (hex) =>
        terrainOf(hex, SEED) === 'plains' &&
        neighbours(hex).some((n) => terrainOf(n, SEED) === 'water' && n.x > 3 && n.y > 3),
    )
    const sea = neighbours(home).find(
      (n) => terrainOf(n, SEED) === 'water' && n.x > 3 && n.y > 3,
    ) as Hex
    const base = replay([
      { type: 'VillageFounded', data: { name: 'Port', at: T0, home, world: 1, seed: SEED } },
    ])
    const state: VillageState = {
      ...base,
      army: { ...base.army, soldier: 10, transport: 1, warship: 2 },
    }
    const send = (units: Record<string, number>) =>
      decide(
        state,
        {
          type: 'SendExpedition',
          expeditionId: 'e1',
          playerId: 'alice',
          tileId: tileIdOf(sea),
          units,
        },
        T0,
      )
    expect(send({ soldier: 5 })).toMatchObject({ ok: false, error: { code: 'FLEET_REQUIRED' } })
    expect(send({ transport: 1, soldier: 10 })).toMatchObject({ ok: true })
    expect(send({ warship: 2 })).toMatchObject({ ok: true })
    expect(hexDistance(home, sea)).toBe(1)
  })
})

describe('Titres', () => {
  it('fait un empereur du roi qui a unifié son village et dix colonies', () => {
    expect(titleOf(1)).toBe('Baron')
    expect(titleOf(6)).toBe('Roi')
    expect(titleOf(10)).toBe('Roi')
    expect(titleOf(11)).toBe('Empereur')
    expect(titleOf(15)).toBe('Empereur')
  })
})

/** Première case de la carte qui satisfait le test. */
function findHex(_seed: number, test: (hex: Hex) => boolean): Hex {
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) if (test({ x, y })) return { x, y }
  }
  throw new Error('Aucune case')
}
