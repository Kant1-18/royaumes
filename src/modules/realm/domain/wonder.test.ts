import { describe, expect, it } from 'vitest'
import { WONDER_BUILDINGS, WONDER_COST, WONDER_LEVEL } from './catalog'
import { decide, evolve, replay, toView, type VillageState } from './village'

const T0 = Date.UTC(2026, 0, 1)

function rich(levels: number): VillageState {
  const base = replay([{ type: 'VillageFounded', data: { name: 'Valombre', at: T0 } }])
  const raised = { ...base.levels }
  for (const b of WONDER_BUILDINGS) raised[b] = levels
  return {
    ...base,
    levels: raised,
    stock: { wood: 1e6, stone: 1e6, gold: 1e6, food: 1e6, iron: 1e6 },
  }
}

describe('Merveille', () => {
  it('demande une capitale développée', () => {
    expect(decide(rich(WONDER_LEVEL - 1), { type: 'BuildWonder' }, T0)).toMatchObject({
      ok: false,
      error: { code: 'WONDER_LOCKED' },
    })
  })

  it('s’achève une fois, à son coût', () => {
    const state = rich(WONDER_LEVEL)
    const result = decide(state, { type: 'BuildWonder' }, T0)
    if (!result.ok) throw new Error(result.error.code)
    const after = result.events.reduce(evolve, state)
    const view = toView(after, T0)
    expect(view.wonder.builtAt).toBe(T0)
    expect(view.stock.wood).toBeCloseTo(1e6 - WONDER_COST.wood, -1)
    expect(decide(after, { type: 'BuildWonder' }, T0)).toMatchObject({
      ok: false,
      error: { code: 'WONDER_BUILT' },
    })
  })
})
