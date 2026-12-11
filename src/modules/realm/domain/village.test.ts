import { describe, expect, it } from 'vitest'
import { MAX_LEVEL } from './catalog'
import {
  decide,
  initialState,
  replay,
  stockAt,
  toView,
  upgradeCost,
  type VillageEvent,
} from './village'

// Instant de référence et conversion des minutes en millisecondes.
const T0 = Date.UTC(2026, 0, 1)
const minutes = (n: number) => n * 60_000

// Un village fondé à T0, point de départ de la plupart des tests.
const founded: VillageEvent = { type: 'VillageFounded', data: { name: 'Valombre', at: T0 } }

/** Applique une décision supposée acceptée et renvoie ses événements. */
function eventsOf(decision: ReturnType<typeof decide>): VillageEvent[] {
  if (!decision.ok) throw new Error(`Décision refusée : ${decision.error.code}`)
  return decision.events
}

describe('Village - fondation', () => {
  it('fonde un village avec le stock et les niveaux de départ', () => {
    const events = eventsOf(decide(initialState, { type: 'FoundVillage', name: 'Valombre' }, T0))
    const state = replay(events)

    expect(state.name).toBe('Valombre')
    expect(state.stock).toEqual({ wood: 100, stone: 50, gold: 0, food: 0, iron: 0 })
    expect(state.levels).toEqual({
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
    })
  })

  it('refuse de fonder un second village', () => {
    const decision = decide(replay([founded]), { type: 'FoundVillage', name: 'Autre' }, T0)
    expect(decision).toEqual({ ok: false, error: { code: 'ALREADY_FOUNDED' } })
  })
})

describe('Village - production paresseuse', () => {
  it('accumule la production en fonction du temps écoulé', () => {
    // Scierie 1 et carrière 1 : 15 bois et 10 pierres par minute.
    const view = toView(replay([founded]), T0 + minutes(5))
    expect(view.stock).toEqual({ wood: 175, stone: 100, gold: 0, food: 0, iron: 0 })
  })

  it("reproduit l'exemple du support : amélioration de la mine à 5 minutes", () => {
    const state = replay([founded])
    const events = eventsOf(
      decide(state, { type: 'UpgradeBuilding', building: 'mine' }, T0 + minutes(5)),
    )
    const after = replay([founded, ...events])

    // Juste après l'amélioration : 175 - 80 bois, 100 - 60 pierres.
    expect(after.stock).toEqual({ wood: 95, stone: 40, gold: 0, food: 0, iron: 0 })
    // Dix minutes plus tard, la mine produit 4 unités d'or par minute.
    expect(toView(after, T0 + minutes(15)).stock).toEqual({
      wood: 245,
      stone: 140,
      gold: 40,
      food: 0,
      iron: 0,
    })
  })

  it("extrapole le stock côté interface à partir d'une vue", () => {
    const view = toView(replay([founded]), T0)
    expect(stockAt(view, T0 + minutes(1))).toEqual({
      wood: 115,
      stone: 60,
      gold: 0,
      food: 0,
      iron: 0,
    })
  })
})

describe('Village - amélioration', () => {
  it('applique la règle de coût', () => {
    expect(upgradeCost('sawmill', 1)).toEqual({ wood: 121, stone: 61 })
    expect(upgradeCost('sawmill', 2)).toEqual({ wood: 246, stone: 123 })
  })

  it('améliore un bâtiment et déduit son coût', () => {
    const events = eventsOf(
      decide(replay([founded]), { type: 'UpgradeBuilding', building: 'quarry' }, T0 + minutes(20)),
    )
    const state = replay([founded, ...events])

    expect(state.levels.quarry).toBe(2)
    // 100 + 20 minutes x 15 = 400 bois, moins 182 pour la carrière.
    expect(state.stock.wood).toBe(218)
  })

  it('indique les ressources manquantes', () => {
    // À T0, la mine coûte 60 pierres et le village n'en possède que 50.
    const decision = decide(replay([founded]), { type: 'UpgradeBuilding', building: 'mine' }, T0)
    expect(decision).toEqual({
      ok: false,
      error: { code: 'INSUFFICIENT_RESOURCES', missing: { stone: 10 } },
    })
  })

  it('refuse une amélioration avant la fondation', () => {
    const decision = decide(initialState, { type: 'UpgradeBuilding', building: 'sawmill' }, T0)
    expect(decision).toEqual({ ok: false, error: { code: 'NOT_FOUNDED' } })
  })

  it('refuse une amélioration au-delà du niveau maximal', () => {
    const atMax: VillageEvent = {
      type: 'BuildingUpgraded',
      data: { building: 'sawmill', toLevel: MAX_LEVEL, cost: {}, at: T0 },
    }
    const decision = decide(
      replay([founded, atMax]),
      { type: 'UpgradeBuilding', building: 'sawmill' },
      T0,
    )
    expect(decision).toEqual({
      ok: false,
      error: { code: 'MAX_LEVEL_REACHED', building: 'sawmill' },
    })
  })

  it("ne modifie jamais l'état reçu", () => {
    const state = replay([founded])
    const copy = structuredClone(state)
    decide(state, { type: 'UpgradeBuilding', building: 'sawmill' }, T0 + minutes(60))
    toView(state, T0 + minutes(60))
    expect(state).toEqual(copy)
  })
})

describe('Village - forge', () => {
  it('ne produit aucune ressource, quel que soit son niveau', () => {
    const forgeAtMax: VillageEvent = {
      type: 'BuildingUpgraded',
      data: { building: 'forge', toLevel: 10, cost: {}, at: T0 },
    }
    const view = toView(replay([founded, forgeAtMax]), T0 + minutes(10))

    expect(view.ratesPerMinute).toEqual({ wood: 15, stone: 10, gold: 0, food: 0, iron: 0 })
    expect(view.stock).toEqual({ wood: 250, stone: 150, gold: 0, food: 0, iron: 0 })
  })
})
