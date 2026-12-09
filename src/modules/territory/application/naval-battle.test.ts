import { describe, expect, it } from 'vitest'
import { navalBattle } from './territory-service'

describe('Bataille navale', () => {
  it('ne fait combattre que les navires : les troupes à bord ne comptent pas', () => {
    // 40 chevaliers en transport contre 2 navires de guerre : la flotte d'escorte décide.
    const outcome = navalBattle({ transport: 2, knight: 40 }, { warship: 2 })
    expect(outcome.victory).toBe(false)
    // Vaincue, la flotte coule avec toutes ses troupes.
    expect(outcome.attackerLosses).toMatchObject({ transport: 2, knight: 40 })
  })

  it('fait vaincre la flotte la plus forte, ses troupes à bord épargnées d’autant', () => {
    const outcome = navalBattle({ warship: 6, transport: 1, soldier: 20 }, { warship: 1 })
    expect(outcome.victory).toBe(true)
    expect(outcome.defenderLosses).toMatchObject({ warship: 1 })
    expect(outcome.attackerLosses.soldier ?? 0).toBeLessThan(20)
  })
})
