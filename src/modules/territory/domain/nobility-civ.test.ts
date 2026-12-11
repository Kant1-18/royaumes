import { describe, expect, it } from 'vitest'
import {
  civRank,
  decideNobility,
  evolveNobility,
  initialNobility,
  type NobilityCommand,
  type NobilityState,
  titleOf,
} from './nobility'

const T0 = Date.UTC(2026, 0, 1)

function run(state: NobilityState, command: NobilityCommand) {
  const decision = decideNobility(state, command, T0)
  if (!decision.ok) throw new Error(decision.error.code)
  return { state: decision.events.reduce(evolveNobility, state), events: decision.events }
}

describe('Titres des règles des ères', () => {
  it('fait baron puis vicomte par le village, puis compte les bourgs', () => {
    expect(titleOf(civRank(1, 0))).toBe('Baron')
    expect(titleOf(civRank(2, 0))).toBe('Vicomte')
    expect(titleOf(civRank(2, 1))).toBe('Comte')
    expect(titleOf(civRank(2, 2))).toBe('Marquis')
    expect(titleOf(civRank(2, 3))).toBe('Duc')
    expect(titleOf(civRank(2, 4))).toBe('Duc')
    expect(titleOf(civRank(2, 5))).toBe('Roi')
    expect(titleOf(civRank(2, 9))).toBe('Roi')
    expect(titleOf(civRank(2, 10))).toBe('Empereur')
  })

  it('unifie le village en deux étapes, puis chaque bourg élève le titre', () => {
    const unify = (site: string, kind: 'village' | 'colony'): NobilityCommand => ({
      type: 'Unify',
      unificationId: `u-${site}`,
      playerId: 'alice',
      site,
      kind,
      tiles: ['1-1'],
      world: 1,
      civ: true,
    })
    let { state, events } = run(initialNobility, unify('10-10', 'village'))
    expect(events[0]).toMatchObject({ type: 'SiteUnified', data: { rank: 1, stage: 1 } })
    ;({ state, events } = run(state, {
      type: 'Deepen',
      unificationId: 'u2',
      site: '10-10',
      tiles: ['2-2'],
      world: 1,
    }))
    expect(events[0]).toMatchObject({ type: 'SiteDeepened', data: { rank: 2, stage: 2 } })
    // Une troisième étape n'existe pas.
    expect(
      decideNobility(
        state,
        { type: 'Deepen', unificationId: 'u3', site: '10-10', tiles: [], world: 1 },
        T0,
      ),
    ).toMatchObject({ ok: false, error: { code: 'ALREADY_UNIFIED' } })
    ;({ state, events } = run(state, unify('20-20', 'colony')))
    expect(events[0]).toMatchObject({ data: { rank: 3 } })
    ;({ state, events } = run(state, unify('30-30', 'colony')))
    expect(events[0]).toMatchObject({ data: { rank: 4 } })
  })
})
