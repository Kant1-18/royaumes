import { describe, expect, it } from 'vitest'
import {
  DECISION_COOLDOWN_MS,
  FEAST_BONUS,
  FEAST_COST,
  FEAST_MS,
  LEVY_FOOD_PER_SOLDIER,
  LEVY_SOLDIERS_PER_LAND,
  TAX_GOLD_PER_LAND,
} from './catalog'
import { decide, evolve, replay, toView, type VillageState } from './village'

const T0 = Date.UTC(2026, 0, 1)
const HOUR = 3_600_000

/** Village au territoire unifié, qui tient trois terres unifiées et une terre gardée. */
function unifiedVillage(): VillageState {
  const base = replay([{ type: 'VillageFounded', data: { name: 'Valombre', at: T0 } }])
  return {
    ...base,
    stock: { wood: 1e4, stone: 1e4, gold: 1e4, food: 1e4, iron: 1e4 },
    villageUnified: true,
    rank: 3,
    territory: {
      '1-1': { seq: 1, held: true, unified: true, yield: {} },
      '1-2': { seq: 1, held: true, unified: true, yield: {} },
      '1-3': { seq: 1, held: true, unified: true, yield: {} },
      '1-4': { seq: 1, held: true, yield: {} },
    },
  }
}

function take(state: VillageState, decision: 'tax' | 'levy' | 'feast', at: number) {
  const result = decide(state, { type: 'TakeDecision', decision }, at)
  if (!result.ok) throw new Error(result.error.code)
  return result.events.reduce(evolve, state)
}

describe('Décisions du village', () => {
  it("restent fermées tant que le territoire du village n'est pas unifié", () => {
    const state = { ...unifiedVillage(), villageUnified: undefined }
    expect(decide(state, { type: 'TakeDecision', decision: 'tax' }, T0)).toMatchObject({
      ok: false,
      error: { code: 'DECISION_LOCKED' },
    })
    expect(toView(state, T0).decisions.every((d) => !d.unlocked)).toBe(true)
  })

  it('réserve l’impôt au comte : il faut trois unifications', () => {
    const state = { ...unifiedVillage(), rank: 2 }
    expect(decide(state, { type: 'TakeDecision', decision: 'tax' }, T0)).toMatchObject({
      ok: false,
      error: { code: 'TITLE_REQUIRED', rank: 3 },
    })
    const tax = toView(state, T0).decisions.find((d) => d.id === 'tax')
    expect(tax).toMatchObject({ unlocked: false, rank: 3 })
    // Les autres décisions restent ouvertes dès l'unification du village.
    expect(toView(state, T0).decisions.find((d) => d.id === 'levy')?.unlocked).toBe(true)
  })

  it('lève l’impôt sur les terres unifiées, une fois par délai', () => {
    const before = unifiedVillage()
    const after = take(before, 'tax', T0)
    expect(after.stock.gold - before.stock.gold).toBeCloseTo(3 * TAX_GOLD_PER_LAND, 0)
    const again = decide(after, { type: 'TakeDecision', decision: 'tax' }, T0 + HOUR)
    expect(again).toMatchObject({
      ok: false,
      error: { code: 'DECISION_COOLDOWN', readyAt: T0 + DECISION_COOLDOWN_MS.tax },
    })
    expect(() => take(after, 'tax', T0 + DECISION_COOLDOWN_MS.tax)).not.toThrow()
  })

  it('lève le ban : des fantassins contre leur nourriture', () => {
    const before = unifiedVillage()
    const after = take(before, 'levy', T0)
    const soldiers = 3 * LEVY_SOLDIERS_PER_LAND
    expect(after.army.soldier).toBe(soldiers)
    expect(before.stock.food - after.stock.food).toBeCloseTo(soldiers * LEVY_FOOD_PER_SOLDIER, 0)
  })

  it('majore la production pendant le festin, et pas après', () => {
    const before = { ...unifiedVillage(), asOf: T0 }
    const feasting = take(before, 'feast', T0)
    expect(before.stock.food - feasting.stock.food).toBeCloseTo(FEAST_COST.food ?? 0, 0)
    const plain = toView(before, T0 + 4 * HOUR).stock.wood - before.stock.wood
    const fed = toView(feasting, T0 + 4 * HOUR).stock.wood - feasting.stock.wood
    // Le bonus ne vaut que pendant les deux heures du festin.
    const perHour = plain / 4
    expect(fed - plain).toBeCloseTo((perHour * FEAST_BONUS * FEAST_MS) / HOUR, 3)
    expect(toView(feasting, T0 + HOUR).decisions.find((d) => d.id === 'feast')?.activeUntil).toBe(
      T0 + FEAST_MS,
    )
  })
})
