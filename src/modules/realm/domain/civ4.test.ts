import { describe, expect, it } from 'vitest'
import { eraMight, unitNameAt } from './civ'
import { SPECIAL_TEXTS, specialOf } from './resources'
import { type TradeCity, tradeRoutes, tradeSlots } from './trade'
import { decide, evolve, initialState, traits, type VillageState } from './village'
import {
  CONTINENT_SEED_BASE,
  mapSizeNameOf,
  mapSizeOf,
  neighbours,
  seedForSize,
  terrainOf,
  villageSites,
} from './world'

const T0 = Date.UTC(2026, 0, 1)

describe('Taille de la carte', () => {
  it('s’inscrit dans la graine ; les cartes déjà tirées restent normales', () => {
    expect(mapSizeOf(CONTINENT_SEED_BASE + 4242)).toBe(64)
    expect(mapSizeNameOf(seedForSize('small', 7))).toBe('small')
    expect(mapSizeOf(seedForSize('large', 7))).toBe(80)
    expect(mapSizeOf(seedForSize('huge', 7))).toBe(96)
    // Une carte normale tirée aujourd'hui garde le terrain d'une carte d'hier.
    const old = CONTINENT_SEED_BASE + 1 + 7
    expect(seedForSize('normal', 7)).toBe(old)
  })

  it('une petite carte est bordée de mer, une immense offre plus d’emplacements', () => {
    const small = seedForSize('small', 99)
    expect(terrainOf({ x: 50, y: 20 }, small)).toBe('water')
    expect(villageSites(seedForSize('huge', 99)).length).toBeGreaterThan(villageSites(small).length)
  })
})

describe('Ressources marines', () => {
  it('se trouvent sur l’eau de la côte, et seulement là', () => {
    const seed = seedForSize('normal', 1234)
    let found = 0
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const special = specialOf({ x, y }, seed)
        if (!special || terrainOf({ x, y }, seed) !== 'water') continue
        found++
        expect(['fish', 'crabs', 'pearls', 'whales']).toContain(special)
        expect(neighbours({ x, y }).some((n) => terrainOf(n, seed) !== 'water')).toBe(true)
      }
    }
    expect(found).toBeGreaterThan(5)
    expect(SPECIAL_TEXTS.fish.kind).toBe('bounty')
    expect(SPECIAL_TEXTS.pearls.kind).toBe('luxury')
  })
})

describe('Unités et ères', () => {
  it('se renforcent et changent de nom à chaque ère', () => {
    const base = { lifestyle: undefined, civ: true as const }
    expect(traits({ ...base, era: 0 }).attack).toBe(1)
    expect(traits({ ...base, era: 3 }).attack).toBeCloseTo(eraMight(3))
    expect(unitNameAt('soldier', 0)).toBe('Guerrier')
    expect(unitNameAt('soldier', 3)).toBe('Mousquetaire')
    expect(unitNameAt('warship', 4)).toBe('Cuirassé')
  })
})

describe('Routes commerciales', () => {
  const seed = seedForSize('normal', 4242)
  const sites = villageSites(seed)
  const city = (seat: string, i: number, capital = true, coastal = false): TradeCity => {
    const hex = sites[i] as { x: number; y: number }
    return { seat, site: `${hex.x}-${hex.y}`, name: `${seat}${i}`, capital, coastal, slots: 1 }
  }

  it('relient les villes les plus rentables ; l’étranger demande un traité', () => {
    const cities = [city('a', 0), city('a', 5, false), city('b', 10)]
    const closed = tradeRoutes(cities, () => false, seed)
    expect(closed.a?.every((r) => !r.foreign)).toBe(true)
    expect(closed.b ?? []).toEqual([])
    const open = tradeRoutes(cities, () => true, seed)
    // La ville étrangère, une capitale, rapporte le plus.
    const reachable = open.a?.filter((r) => r.foreign) ?? []
    for (const r of reachable) expect(r.gold).toBeGreaterThan(0)
    expect(open.a?.length).toBeLessThanOrEqual(2)
  })

  it('ouvrent plus de créneaux avec un port et au fil des ères', () => {
    expect(tradeSlots(false, 0)).toBe(1)
    expect(tradeSlots(true, 0)).toBe(2)
    expect(tradeSlots(true, 4)).toBe(4)
  })

  it('rapportent de l’or au village, qui s’en souvient', () => {
    let state: VillageState = evolve(initialState, {
      type: 'VillageFounded',
      data: { name: 'Valombre', at: T0, home: { x: 30, y: 30 }, world: 1, seed, civ: true },
    })
    const route = {
      from: '30-30',
      fromName: 'Valombre',
      to: '40-30',
      toName: 'Brumeval',
      partner: 'b',
      gold: 2,
      foreign: true,
      overseas: false,
    }
    const decision = decide(state, { type: 'SetTradeRoutes', routes: [route] }, T0)
    if (!decision.ok) throw new Error(decision.error.code)
    state = decision.events.reduce(evolve, state)
    expect(decide(state, { type: 'SetTradeRoutes', routes: [route] }, T0)).toEqual({
      ok: true,
      events: [],
    })
    const later = evolve(state, {
      type: 'StandingAdjusted',
      data: { prestige: 1, piety: 0, reason: 'x', at: T0 + 60 * 60_000 },
    })
    expect(later.tradeEarned).toBeCloseTo(120)
  })
})

describe('Victoires des ères', () => {
  it('le Grand Projet demande la dernière ère', () => {
    const state: VillageState = {
      ...evolve(initialState, {
        type: 'VillageFounded',
        data: { name: 'Valombre', at: T0, home: { x: 30, y: 30 }, world: 1, seed: 0, civ: true },
      }),
      villageUnified: true,
      stock: { wood: 1e7, stone: 1e7, gold: 1e7, food: 1e7, iron: 1e7 },
    }
    expect(decide(state, { type: 'TakeDecision', decision: 'grand_project' }, T0)).toMatchObject({
      ok: false,
      error: { code: 'ERA_REQUIRED' },
    })
    const modern = { ...state, era: 5, science: 40_000 }
    const done = decide(modern, { type: 'TakeDecision', decision: 'grand_project' }, T0)
    if (!done.ok) throw new Error(done.error.code)
    const after = done.events.reduce(evolve, modern)
    expect(after.projectAt).toBe(T0)
    expect(after.science).toBeCloseTo(10_000)
  })
})

describe('Colonies et titres', () => {
  it('les colonies s’ouvrent au titre de vicomte', () => {
    const state: VillageState = {
      ...evolve(initialState, {
        type: 'VillageFounded',
        data: { name: 'Valombre', at: T0, home: { x: 30, y: 30 }, world: 1, seed: 0, civ: true },
      }),
      rank: 1,
    }
    const found = { type: 'FoundColony', colonyId: 'c', name: 'Bourg', tileId: '31-30' } as const
    expect(decide(state, found, T0)).toEqual({
      ok: false,
      error: { code: 'TITLE_REQUIRED', rank: 2 },
    })
    const viscount = decide({ ...state, rank: 2 }, found, T0)
    expect(viscount.ok || viscount.error.code !== 'TITLE_REQUIRED').toBe(true)
  })
})
