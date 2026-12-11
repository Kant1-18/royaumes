import { describe, expect, it } from 'vitest'
import { BUILD_RADIUS, buildingBonus, placementCandidates, placementError } from './capital'
import { decide, evolve, ratesOf, replay, type VillageState } from './village'
import {
  CONTINENT_SEED_BASE,
  type Hex,
  hexDistance,
  neighbours,
  terrainOf,
  tileIdOf,
  villageSites,
} from './world'

const T0 = Date.UTC(2026, 0, 1)
const SEED = CONTINENT_SEED_BASE + 4242
const HOME: Hex = villageSites(SEED)[40] as Hex

/** Capitale fondée dans une partie, riche, sur la carte de continents. */
function capital(): VillageState {
  const result = decide(
    replay([]),
    { type: 'FoundVillage', name: 'Valombre', home: HOME, world: 1, seed: SEED },
    T0,
  )
  if (!result.ok) throw new Error(result.error.code)
  const founded = result.events.reduce(evolve, replay([]))
  return {
    ...founded,
    stock: { wood: 1e6, stone: 1e6, gold: 1e6, food: 1e6, iron: 1e6 },
    levels: { ...founded.levels, barracks: 10 },
  }
}

describe('La capitale sur la carte', () => {
  it('pose les bâtiments de départ au mieux, autour du village', () => {
    const state = capital()
    expect(Object.keys(state.placements ?? {}).sort()).toEqual(['quarry', 'sawmill'])
    for (const tileId of Object.values(state.placements ?? {}) as string[]) {
      const [x, y] = tileId.split('-').map(Number)
      const d = hexDistance(HOME, { x: x as number, y: y as number })
      expect(d).toBeGreaterThan(0)
      expect(d).toBeLessThanOrEqual(BUILD_RADIUS)
    }
  })

  it('demande une case à la construction, et refuse une case impossible', () => {
    const state = capital()
    expect(decide(state, { type: 'UpgradeBuilding', building: 'farm' }, T0)).toMatchObject({
      ok: false,
      error: { code: 'PLACEMENT_REQUIRED' },
    })
    const taken = state.placements?.sawmill as string
    expect(
      decide(state, { type: 'UpgradeBuilding', building: 'farm', tileId: taken }, T0),
    ).toMatchObject({ ok: false, error: { code: 'PLACEMENT_INVALID' } })
    const far = tileIdOf({ x: HOME.x + BUILD_RADIUS + 1, y: HOME.y })
    expect(
      decide(state, { type: 'UpgradeBuilding', building: 'farm', tileId: far }, T0),
    ).toMatchObject({ ok: false, error: { code: 'PLACEMENT_INVALID' } })
  })

  it('bâtit sur la case choisie, et majore la production selon le terrain', () => {
    const state = capital()
    const best = placementCandidates('farm', HOME, SEED, Object.values(state.placements ?? {}))[0]
    expect(best).toBeDefined()
    const decision = decide(
      state,
      { type: 'UpgradeBuilding', building: 'farm', tileId: best?.tileId },
      T0,
    )
    if (!decision.ok) throw new Error(decision.error.code)
    const built = decision.events.reduce(evolve, state)
    expect(built.placements?.farm).toBe(best?.tileId)
    // La ferme de niveau 1 produit 12 nourriture, majorée de son bonus de terrain.
    expect(ratesOf(built).food).toBeCloseTo(12 * (1 + (best?.bonus ?? 0)), 5)
  })

  it('compte le terrain favori sous le bâtiment et autour', () => {
    const forest = [HOME, ...neighbours(HOME)].find((h) => terrainOf(h, SEED) === 'forest')
    if (forest) expect(buildingBonus('sawmill', forest, SEED)).toBeGreaterThanOrEqual(0.25)
    expect(buildingBonus('barracks', HOME, SEED)).toBe(0)
    expect(placementError('farm', tileIdOf(HOME), HOME, SEED, [])).not.toBeNull()
  })

  it('construit les navires au port seulement', () => {
    const state = capital()
    expect(decide(state, { type: 'TrainUnits', unit: 'transport', count: 1 }, T0)).toMatchObject({
      ok: false,
      error: { code: 'HARBOR_REQUIRED', level: 1 },
    })
    const harbored = { ...state, levels: { ...state.levels, harbor: 1 } }
    expect(decide(harbored, { type: 'TrainUnits', unit: 'transport', count: 1 }, T0)).toMatchObject(
      {
        ok: true,
      },
    )
  })
})

describe('Bonus de terrain spécialisés', () => {
  // Première case de chaque terrain sur la carte, et de ses voisines.
  const find = (terrain: string) => {
    for (let y = 1; y < 60; y++) {
      for (let x = 1; x < 60; x++) {
        if (terrainOf({ x, y }, SEED) === terrain) return { x, y }
      }
    }
    throw new Error(terrain)
  }

  it('ne donne un bonus qu’au bâtiment posé sur son terrain', () => {
    expect(buildingBonus('farm', find('plains'), SEED)).toBe(0)
    expect(buildingBonus('farm', find('ironvein'), SEED)).toBe(0)
    expect(buildingBonus('library', find('plains'), SEED)).toBe(0)
    expect(buildingBonus('library', find('ruins'), SEED)).toBeGreaterThanOrEqual(0.3)
    expect(buildingBonus('farm', find('fields'), SEED)).toBeGreaterThanOrEqual(0.25)
  })

  it('plafonne le bonus, et préfère le filon de fer aux collines pour la fonderie', () => {
    expect(buildingBonus('farm', find('fields'), SEED)).toBeLessThanOrEqual(0.4)
    const onIron = buildingBonus('smelter', find('ironvein'), SEED)
    const onHills = buildingBonus('smelter', find('hills'), SEED)
    expect(onIron).toBeGreaterThan(onHills)
    expect(onHills).toBeGreaterThan(0)
  })
})
