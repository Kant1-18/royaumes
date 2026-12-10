import { describe, expect, it } from 'vitest'
import type { Lifestyle } from './catalog'
import { DECISION_COOLDOWN_MS, LEVY_FOOD_PER_SOLDIER, TAX_GOLD_PER_LAND } from './catalog'
import { effectsOf } from './lifestyle'
import { decide, evolve, ratesOf, replay, toView, type VillageState } from './village'
import { fight, NO_ARMY } from './war'

const T0 = Date.UTC(2026, 0, 1)

/** Village au territoire unifié (trois terres), du mode de vie donné. */
function village(lifestyle?: Lifestyle): VillageState {
  const base = replay([
    {
      type: 'VillageFounded',
      data: { name: 'Valombre', at: T0, ...(lifestyle ? { lifestyle } : {}) },
    },
  ])
  return {
    ...base,
    stock: { wood: 1e4, stone: 1e4, gold: 1e4, food: 1e4, iron: 1e4 },
    villageUnified: true,
    rank: 3,
    territory: {
      '1-1': { seq: 1, held: true, unified: true, yield: {} },
      '1-2': { seq: 1, held: true, unified: true, yield: {} },
      '1-3': { seq: 1, held: true, unified: true, yield: {} },
    },
  }
}

const decision = (state: VillageState, id: 'tax' | 'levy') => {
  const view = toView(state, T0).decisions.find((d) => d.id === id)
  if (!view) throw new Error(id)
  return view
}

describe('Modes de vie', () => {
  it('sans mode de vie, rien ne change', () => {
    expect(effectsOf(undefined)).toMatchObject({ attack: 1, production: 1, buildCost: 1 })
  })

  it('Intendance : production majorée, bâtiments moins chers, impôt majoré', () => {
    const plain = village()
    const steward = village('stewardship')
    expect(ratesOf(steward).wood).toBeCloseTo(ratesOf(plain).wood * 1.15)
    const cost = (s: VillageState) => toView(s, T0).nextCosts.farm?.wood ?? 0
    expect(cost(steward)).toBeLessThan(cost(plain))
    expect(decision(steward, 'tax').gain.gold).toBe(Math.round(3 * TAX_GOLD_PER_LAND * 1.5))
  })

  it('Martial : entraînement plus rapide et levée moins chère', () => {
    const plain = toView(village(), T0)
    const martial = toView(village('martial'), T0)
    expect(martial.trainingMs.soldier).toBeLessThan(plain.trainingMs.soldier)
    expect(decision(village('martial'), 'levy').cost.food).toBeLessThan(
      3 * LEVY_FOOD_PER_SOLDIER * 1,
    )
  })

  it('Érudition : colonies moins chères, décisions reprises plus tôt', () => {
    const plain = toView(village(), T0)
    const learned = village('learning')
    expect(toView(learned, T0).nextColonyCost?.wood ?? 0).toBeLessThan(
      plain.nextColonyCost?.wood ?? 0,
    )
    const result = decide(learned, { type: 'TakeDecision', decision: 'tax' }, T0)
    if (!result.ok) throw new Error(result.error.code)
    const after = result.events.reduce(evolve, learned)
    expect(decision(after, 'tax').readyAt).toBe(T0 + Math.round(DECISION_COOLDOWN_MS.tax * 0.7))
  })

  it("Martial et Intrigue : l'attaque et le butin sont majorés", () => {
    const defenders = { ...NO_ARMY, soldier: 10 }
    const stock = { wood: 1000, stone: 1000, gold: 1000, food: 1000, iron: 1000 }
    // La plus forte armée qui échoue encore : majorée de 15 %, elle l'emporte.
    let n = 1
    while (fight({ soldier: n + 1 }, defenders, 0, stock).victory === false) n++
    expect(fight({ soldier: n }, defenders, 0, stock).victory).toBe(false)
    expect(fight({ soldier: n }, defenders, 0, stock, { attackFactor: 1.15 }).victory).toBe(true)
    const weak = { ...NO_ARMY, soldier: 1 }
    const plain = fight({ soldier: 3000 }, weak, 0, stock).loot
    const sly = fight({ soldier: 3000 }, weak, 0, stock, { lootFactor: 1.25 }).loot
    expect(sly.wood ?? 0).toBeGreaterThan(plain.wood ?? 0)
  })
})
