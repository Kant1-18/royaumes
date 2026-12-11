import { describe, expect, it } from 'vitest'
import { CAPITAL_GROUNDS, ERA_COSTS, ERA_LEVEL_CAP, improvementCost } from './civ'
import { LUXURY_BONUS, SPECIAL_TEXTS, specialOf } from './resources'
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

/** Capitale fondée aux règles Civ, sans ses terres de départ. */
function founded(home: Hex = HOME): VillageState {
  return apply(
    initialState,
    decide(
      initialState,
      { type: 'FoundVillage', name: 'Valombre', home, world: 1, seed: SEED, civ: true },
      T0,
    ),
  )
}

/** Les cases autour de la capitale, unifiées dès la fondation (le Territoire les annonce). */
function withGrounds(state: VillageState, home: Hex = HOME): VillageState {
  const territory = { ...state.territory }
  for (const hex of hexesWithin(home, CAPITAL_GROUNDS)) {
    territory[tileIdOf(hex)] = { seq: 1, held: true, unified: true, yield: {} }
  }
  return { ...state, territory }
}

/** Capitale fondée aux règles Civ, riche, avec ses terres de départ. */
function civ(): VillageState {
  return { ...withGrounds(founded()), stock: { ...RICH } }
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
  it('fonde la capitale à l’Antiquité ; la première scierie et la première carrière sont offertes', () => {
    let state = {
      ...withGrounds(founded()),
      stock: { wood: 0, stone: 0, gold: 0, food: 0, iron: 0 },
    }
    const view = toView(state, T0)
    expect(view.civ).toMatchObject({ era: 0, levelCap: ERA_LEVEL_CAP[0], heldOnly: true })
    expect(view.civ?.improvements).toEqual([])
    expect(view.civ?.buildCosts.sawmill).toEqual({})
    expect(view.civ?.buildCosts.quarry).toEqual({})
    // Sans un sou, le joueur pose ses deux premiers bâtiments où il veut.
    const first = freeLand(state)
    state = apply(
      state,
      decide(state, { type: 'BuildImprovement', building: 'sawmill', tileId: first }, T0),
    )
    const second = freeLand(state)
    state = apply(
      state,
      decide(state, { type: 'BuildImprovement', building: 'quarry', tileId: second }, T0),
    )
    expect(toView(state, T0).ratesPerMinute.wood).toBeGreaterThan(0)
    // La seconde scierie, elle, se paie.
    expect(toView(state, T0).civ?.buildCosts.sawmill).toEqual(improvementCost('sawmill', 1, 1))
  })

  it('ne bâtit que sur les cases contrôlées : unifiées, ou gardées par une troupe', () => {
    const bare = { ...founded(), stock: { ...RICH } }
    const tileId = freeLand(bare)
    expect(decide(bare, { type: 'BuildImprovement', building: 'farm', tileId }, T0)).toMatchObject({
      ok: false,
      error: { code: 'PLACEMENT_INVALID' },
    })
    // Une case gardée par une troupe suffit.
    const guarded = {
      ...bare,
      territory: { [tileId]: { seq: 1, held: true, yield: {} } },
    }
    expect(decide(guarded, { type: 'BuildImprovement', building: 'farm', tileId }, T0).ok).toBe(
      true,
    )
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

describe('Ressources spéciales', () => {
  it('sème des ressources sur les cartes de continents, et aucune sur une carte ancienne', () => {
    const tiles = hexesWithin({ x: 32, y: 32 }, 20)
    const found = tiles.filter((h) => specialOf(h, SEED) !== null)
    expect(found.length).toBeGreaterThan(20)
    expect(tiles.some((h) => specialOf(h, 0) !== null)).toBe(false)
  })

  it('exploite une ressource par un aménagement : luxe et unités', () => {
    // Une capitale dont le territoire porte une ressource de luxe, sur une terre bâtissable.
    let home: Hex | null = null
    let luxury: string | null = null
    for (const site of villageSites(SEED)) {
      const tile = hexesWithin(site, CAPITAL_GROUNDS).find((h) => {
        const special = specialOf(h, SEED)
        return (
          hexDistance(h, site) > 0 &&
          special !== null &&
          SPECIAL_TEXTS[special].kind === 'luxury' &&
          !['water', 'mountain'].includes(terrainOf(h, SEED))
        )
      })
      if (tile) {
        home = site
        luxury = tileIdOf(tile)
        break
      }
    }
    if (!home || !luxury) throw new Error('aucune capitale près d’un luxe')
    let state: VillageState = { ...withGrounds(founded(home), home), stock: { ...RICH } }
    const before = toView(state, T0).civ?.luxuryBonus
    expect(before).toBe(0)
    state = apply(
      state,
      decide(state, { type: 'BuildImprovement', building: 'farm', tileId: luxury }, T0),
    )
    expect(toView(state, T0).civ?.luxuryBonus).toBeCloseTo(LUXURY_BONUS)
    // Le chevalier demande des chevaux exploités.
    const knightReady = { ...state, era: 2, levels: { ...state.levels, barracks: 10 } }
    const refused = decide(knightReady, { type: 'TrainUnits', unit: 'knight', count: 1 }, T0)
    if (!toView(knightReady, T0).civ?.specials.includes('horses')) {
      expect(refused).toMatchObject({
        ok: false,
        error: { code: 'RESOURCE_REQUIRED', resource: 'horses' },
      })
    }
  })
})

describe('Bourgs (règles des ères)', () => {
  it('bâtit sur les cases contrôlées autour d’un bourg, dont la production vient des aménagements', () => {
    const base = civ()
    // Un bourg à quelques cases de la capitale.
    const site = hexesWithin(HOME, 9).find(
      (h) => hexDistance(h, HOME) >= 7 && !['water', 'mountain'].includes(terrainOf(h, SEED)),
    ) as Hex
    const boroughTile = tileIdOf(site)
    const state: VillageState = {
      ...base,
      colonies: {
        b1: {
          colonyId: 'b1',
          name: 'Hautbourg',
          tileId: boroughTile,
          levels: base.levels,
          foundedAt: T0,
          borough: true,
        },
      },
    }
    const near = hexesWithin(site, 2)
      .filter((h) => hexDistance(h, site) > 0 && hexDistance(h, HOME) > CAPITAL_GROUNDS)
      .filter((h) => !['water', 'mountain'].includes(terrainOf(h, SEED)))
      .map(tileIdOf)[0] as string
    // Une case du bourg qui n'est pas contrôlée ne se bâtit pas ; unifiée avec lui, si.
    expect(
      decide(state, { type: 'BuildImprovement', building: 'farm', tileId: near }, T0),
    ).toMatchObject({ ok: false, error: { code: 'PLACEMENT_INVALID' } })
    const held: VillageState = {
      ...state,
      territory: { ...state.territory, [near]: { seq: 1, held: true, unified: true, yield: {} } },
    }
    const built = apply(
      held,
      decide(held, { type: 'BuildImprovement', building: 'farm', tileId: near }, T0),
    )
    expect(built.improvements?.[near]).toEqual({ building: 'farm', level: 1 })
    expect(toView(built, T0).civ?.territory).toContain(near)
    // Ses bâtiments de production ne s'améliorent plus en bloc ; son rempart, si.
    expect(
      decide(built, { type: 'UpgradeColony', colonyId: 'b1', building: 'farm' }, T0),
    ).toMatchObject({ ok: false, error: { code: 'USE_IMPROVEMENTS' } })
  })
})
