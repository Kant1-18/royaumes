import { describe, expect, it } from 'vitest'
import { evolveMarch, initialMarch, type March, stepDelay } from './march'

const T0 = Date.UTC(2026, 0, 1)

const march: March = {
  expeditionId: 'r1',
  playerId: 'nina',
  playerName: 'Brumeval',
  units: { soldier: 8 },
  path: ['1-1', '1-2', '1-3', '1-4'],
  stepMs: 5_000,
  startedAt: T0,
  world: 0,
  raid: { defenderId: 'alice' },
}

describe('Territoire - marche', () => {
  it('programme chaque pas à son échéance depuis le départ, et rattrape les pas en retard', () => {
    expect(stepDelay(march, 0, T0)).toBe(5_000)
    expect(stepDelay(march, 2, T0 + 5_000)).toBe(10_000)
    // Traité avec du retard, le pas suivant n'attend que ce qui reste jusqu'à son échéance ;
    // échu, il est aussitôt disponible.
    expect(stepDelay(march, 1, T0 + 8_000)).toBe(2_000)
    expect(stepDelay(march, 1, T0 + 60_000)).toBe(0)
  })

  it("s'arrête pour combattre, puis reprend avec les survivants", () => {
    let state = evolveMarch(initialMarch, { type: 'MarchStarted', data: { ...march, at: T0 } })
    state = evolveMarch(state, { type: 'MarchHalted', data: { index: 1, at: T0 } })
    expect(state).toMatchObject({ index: 1, status: 'halted' })
    state = evolveMarch(state, {
      type: 'MarchFought',
      data: { index: 1, units: { soldier: 5 }, at: T0 },
    })
    expect(state).toMatchObject({ index: 1, status: 'marching', march: { units: { soldier: 5 } } })
  })
})
