import { describe, expect, it } from 'vitest'
import { GOLD_PER_TRAINING_MINUTE, INSTANT_PRICE_GROWTH } from './catalog'
import {
  decide,
  evolve,
  goldToHasten,
  replay,
  toView,
  trainingCost,
  type VillageEvent,
  type VillageState,
} from './village'

const T0 = Date.UTC(2026, 0, 1)
const founded: VillageEvent = { type: 'VillageFounded', data: { name: 'Valombre', at: T0 } }

/** Village riche, à la caserne développée : de quoi entraîner des unités d'élite. */
const rich: VillageState = {
  ...replay([founded]),
  stock: { wood: 1e5, stone: 1e5, gold: 1e5, food: 1e5, iron: 1e5 },
  asOf: T0,
  levels: { ...replay([founded]).levels, barracks: 10 },
}
const SOLDIER_MS = toView(rich, T0).trainingMs.soldier

function apply(state: VillageState, decision: ReturnType<typeof decide>) {
  if (!decision.ok) throw new Error(decision.error.code)
  return decision.events.reduce(evolve, state)
}

describe('Village - entraînement payé en or', () => {
  it("convertit le temps en or, au moins une pièce dès qu'il reste du temps", () => {
    expect(goldToHasten(0)).toBe(0)
    expect(goldToHasten(1)).toBe(1)
    expect(goldToHasten(60_000)).toBe(GOLD_PER_TRAINING_MINUTE)
    expect(goldToHasten(90_000)).toBe(Math.ceil(1.5 * GOLD_PER_TRAINING_MINUTE))
  })

  it("achète un lot sur-le-champ : ressources du lot, plus l'or de son temps", () => {
    const gold = goldToHasten(60 * SOLDIER_MS)
    const state = apply(
      rich,
      decide(rich, { type: 'TrainUnits', unit: 'soldier', count: 60, instant: true }, T0),
    )
    const cost = trainingCost('soldier', 60)
    expect(state.army.soldier).toBe(60)
    expect(state.training).toEqual([])
    expect(state.stock.food).toBe(1e5 - (cost.food ?? 0))
    expect(state.stock.gold).toBe(1e5 - gold)

    // Sans assez d'or, l'achat est refusé ; l'entraînement ordinaire reste possible.
    const poor = { ...rich, stock: { ...rich.stock, gold: 0 } }
    expect(
      decide(poor, { type: 'TrainUnits', unit: 'soldier', count: 60, instant: true }, T0),
    ).toEqual({ ok: false, error: { code: 'INSUFFICIENT_RESOURCES', missing: { gold } } })
  })

  it("renchérit chaque achat en or d'une même unité, et pas des autres", () => {
    const buy = (state: VillageState, unit: 'soldier' | 'archer') =>
      apply(state, decide(state, { type: 'TrainUnits', unit, count: 10, instant: true }, T0))
    const base = goldToHasten(10 * SOLDIER_MS)
    let state = buy(rich, 'soldier')
    expect(state.stock.gold).toBe(1e5 - base)
    // Le deuxième achat de fantassins coûte 20 % d'or de plus, le troisième 44 %.
    const second = Math.ceil(base * INSTANT_PRICE_GROWTH)
    const before = state.stock.gold
    state = buy(state, 'soldier')
    expect(before - state.stock.gold).toBe(second)
    expect(toView(state, T0).instantFactors.soldier).toBeCloseTo(INSTANT_PRICE_GROWTH ** 2)
    // Les archers ne sont pas renchéris par les fantassins.
    expect(toView(state, T0).instantFactors.archer).toBe(1)
    const archerGold = goldToHasten(10 * toView(rich, T0).trainingMs.archer)
    const beforeArchers = state.stock.gold
    state = buy(state, 'archer')
    expect(beforeArchers - state.stock.gold).toBe(archerGold)

    // Terminer en or un lot de la file compte aussi, pour sa sorte d'unité.
    state = apply(state, decide(state, { type: 'TrainUnits', unit: 'soldier', count: 10 }, T0))
    const batch = state.training[0]
    if (!batch) throw new Error('lot attendu')
    const hasten = toView(state, T0).training[0]?.gold
    expect(hasten).toBe(Math.ceil(goldToHasten(batch.readyAt - T0) * INSTANT_PRICE_GROWTH ** 2))
    state = apply(state, decide(state, { type: 'HastenTraining', readyAt: batch.readyAt }, T0))
    expect(toView(state, T0).instantFactors.soldier).toBeCloseTo(INSTANT_PRICE_GROWTH ** 3)
  })

  it('termine un lot de la file contre son or, et avance les lots suivants', () => {
    let state = rich
    for (const count of [30, 30, 30]) {
      state = apply(state, decide(state, { type: 'TrainUnits', unit: 'soldier', count }, T0))
    }
    const [first, second, third] = state.training
    if (!first || !second || !third) throw new Error('file incomplète')
    const later = T0 + 10 * SOLDIER_MS
    // Le deuxième lot ne commence qu'à la fin du premier : son temps entier se paie.
    const own = second.readyAt - first.readyAt
    const hastened = apply(
      state,
      decide(state, { type: 'HastenTraining', readyAt: second.readyAt }, later),
    )
    expect(hastened.army.soldier).toBe(30)
    expect(hastened.stock.gold).toBe(1e5 - goldToHasten(own))
    expect(hastened.training).toEqual([first, { ...third, readyAt: third.readyAt - own }])
    // Le lot en cours ne coûte que son temps restant, et la vue l'annonce.
    expect(toView(state, later).training[0]?.gold).toBe(goldToHasten(first.readyAt - later))
    expect(decide(state, { type: 'HastenTraining', readyAt: 1 }, later)).toEqual({
      ok: false,
      error: { code: 'BATCH_NOT_FOUND' },
    })
  })

  it("achète un lot d'élite une fois équipé, et rend l'or si la Forge refuse", () => {
    const order = decide(
      rich,
      { type: 'TrainUnits', unit: 'champion', count: 2, instant: true, batchId: 'b1' },
      T0,
    )
    const waiting = apply(rich, order)
    expect(waiting.army.champion).toBe(0)
    const equipped = apply(
      waiting,
      decide(waiting, { type: 'RecordEquipment', batchId: 'b1', outcome: 'withdrawn' }, T0),
    )
    expect(equipped.army.champion).toBe(2)
    expect(equipped.training).toEqual([])

    const refused = apply(
      waiting,
      decide(waiting, { type: 'RecordEquipment', batchId: 'b1', outcome: 'refused' }, T0),
    )
    expect(refused.stock.gold).toBe(rich.stock.gold)
  })
})

describe('Village - historique de la caserne', () => {
  it('garde les lots entraînés, achetés, terminés en or et refusés, récents d’abord', () => {
    let state = apply(rich, decide(rich, { type: 'TrainUnits', unit: 'soldier', count: 3 }, T0))
    state = apply(
      state,
      decide(state, { type: 'TrainUnits', unit: 'spearman', count: 2, instant: true }, T0),
    )
    const readyAt = state.training[0]?.readyAt as number
    state = apply(state, decide(state, { type: 'HastenTraining', readyAt }, T0 + 1000))
    state = apply(
      state,
      decide(state, { type: 'TrainUnits', unit: 'sapper', count: 5, batchId: 'b1' }, T0 + 2000),
    )
    state = apply(
      state,
      decide(state, { type: 'RecordEquipment', batchId: 'b1', outcome: 'refused', missing: 2 }, T0),
    )
    expect(toView(state, T0 + 3000).barracksLog).toMatchObject([
      { unit: 'sapper', count: 5, outcome: 'refused', equipment: 'pickaxe', missing: 2 },
      { unit: 'spearman', count: 2, outcome: 'bought' },
      { unit: 'soldier', count: 3, outcome: 'hastened', readyAt: T0 + 1000 },
    ])
  })
})
