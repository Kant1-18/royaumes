import { describe, expect, it } from 'vitest'
import { CAPITAL_GROUNDS, ERA_COSTS, ERA_LEVEL_CAP, improvementCost } from './civ'
import { decide, evolve, initialState, toView, type VillageState } from './village'
import {
  CONTINENT_SEED_BASE,
  type Hex,
  hexDistance,
  hexesWithin,
  terrainOf,
  tileIdOf,
  villageSites,
} from './world'

const T0 = Date.UTC(2026, 0, 1)
const SEED = CONTINENT_SEED_BASE + 4242
const HOME: Hex = villageSites(SEED)[40] as Hex
const RICH = { wood: 1e6, stone: 1e6, gold: 1e6, food: 1e6, iron: 1e6 }

function apply(state: VillageState, decision: ReturnType<typeof decide>) {
  if (!decision.ok) throw new Error(decision.error.code)
  return decision.events.reduce(evolve, state)
}

/** Capitale fondée aux règles Civ, riche. */
function civ(): VillageState {
  const founded = apply(
    initialState,
    decide(
      initialState,
      { type: 'FoundVillage', name: 'Valombre', home: HOME, world: 1, seed: SEED, civ: true },
      T0,
    ),
  )
  return { ...founded, stock: { ...RICH } }
}

/** Case libre du territoire, d'un terrain à terre. */
function freeLand(state: VillageState, skip: string[] = []) {
  return hexesWithin(HOME, CAPITAL_GROUNDS)
    .filter((h) => hexDistance(h, HOME) > 0)
    .filter((h) => !['water', 'mountain'].includes(terrainOf(h, SEED)))
    .map(tileIdOf)
    .find((id) => !(id in (state.improvements ?? {})) && !skip.includes(id)) as string
}

describe('Règles Civ', () => {
  it('fonde la capitale avec ses aménagements de départ, à l’Antiquité', () => {
    const state = civ()
    const view = toView(state, T0)
    expect(view.civ).toMatchObject({ era: 0, levelCap: ERA_LEVEL_CAP[0] })
    expect(view.civ?.improvements.map((i) => i.building).sort()).toEqual(['quarry', 'sawmill'])
    expect(view.ratesPerMinute.wood).toBeGreaterThan(0)
  })

  it('bâtit plusieurs aménagements d’une même sorte, chacun plus cher', () => {
    let state = civ()
    const first = freeLand(state)
    state = apply(
      state,
      decide(state, { type: 'BuildImprovement', building: 'farm', tileId: first }, T0),
    )
    const second = freeLand(state)
    const before = toView(state, T0).civ?.buildCosts.farm
    expect(before).toEqual(improvementCost('farm', 1, 1))
    state = apply(
      state,
      decide(state, { type: 'BuildImprovement', building: 'farm', tileId: second }, T0),
    )
    const farms = toView(state, T0).civ?.improvements.filter((i) => i.building === 'farm') ?? []
    expect(farms).toHaveLength(2)
    expect(state.levels.farm).toBe(2)
    expect(toView(state, T0).ratesPerMinute.food).toBeGreaterThan(0)
    // Une case occupée, ou hors du territoire, est refusée.
    expect(
      decide(state, { type: 'BuildImprovement', building: 'farm', tileId: first }, T0),
    ).toMatchObject({ ok: false, error: { code: 'PLACEMENT_INVALID' } })
    const far = tileIdOf({ x: HOME.x + CAPITAL_GROUNDS + 2, y: HOME.y })
    expect(
      decide(state, { type: 'BuildImprovement', building: 'farm', tileId: far }, T0),
    ).toMatchObject({ ok: false, error: { code: 'PLACEMENT_INVALID' } })
  })

  it('plafonne les niveaux à l’ère, et réserve des bâtiments et unités aux ères suivantes', () => {
    let state = civ()
    const tileId = freeLand(state)
    expect(decide(state, { type: 'BuildImprovement', building: 'mine', tileId }, T0)).toMatchObject(
      { ok: false, error: { code: 'ERA_REQUIRED', era: 1 } },
    )
    state = apply(state, decide(state, { type: 'BuildImprovement', building: 'farm', tileId }, T0))
    for (let level = 1; level < (ERA_LEVEL_CAP[0] ?? 0); level++) {
      state = apply(state, decide(state, { type: 'UpgradeImprovement', tileId }, T0))
    }
    expect(decide(state, { type: 'UpgradeImprovement', tileId }, T0)).toMatchObject({
      ok: false,
      error: { code: 'ERA_CAP' },
    })
    // Les bâtiments de production ne s'améliorent plus en un seul exemplaire.
    expect(decide(state, { type: 'UpgradeBuilding', building: 'sawmill' }, T0)).toMatchObject({
      ok: false,
      error: { code: 'USE_IMPROVEMENTS' },
    })
    const armed = { ...state, levels: { ...state.levels, barracks: 10 } }
    expect(decide(armed, { type: 'TrainUnits', unit: 'knight', count: 1 }, T0)).toMatchObject({
      ok: false,
      error: { code: 'ERA_REQUIRED', era: 2 },
    })
  })

  it('accumule le Savoir, et passe à l’ère suivante', () => {
    const state = civ()
    const needed = ERA_COSTS[1]?.science ?? 0
    expect(decide(state, { type: 'AdvanceEra' }, T0)).toMatchObject({
      ok: false,
      error: { code: 'SCIENCE_REQUIRED' },
    })
    // Le Savoir de la capitale seule, avec le temps.
    const rate = toView(state, T0).civ?.sciencePerMinute ?? 0
    expect(rate).toBeGreaterThan(0)
    const later = T0 + Math.ceil(needed / rate) * 60_000
    const after = apply(state, decide(state, { type: 'AdvanceEra' }, later))
    expect(toView(after, later).civ).toMatchObject({ era: 1, levelCap: ERA_LEVEL_CAP[1] })
    expect(toView(after, later).civ?.buildCosts.mine).not.toBeNull()
  })
})
