import { describe, expect, it } from 'vitest'
import { HOLD_MS, judge, type Standing } from './victories'

const lord = (seatId: string, extra: Partial<Standing> = {}): Standing => ({
  seatId,
  name: seatId.toUpperCase(),
  score: 0,
  nobility: 1,
  tiles: 0,
  placed: true,
  wonder: false,
  suzerain: null,
  allies: [],
  ...extra,
})

const ALL = ['domination', 'hegemony', 'empire', 'prosperity', 'alliance', 'prestige'] as const
const T = Date.UTC(2026, 0, 10)
const END = T + 10 * HOLD_MS

describe('Victoires', () => {
  it('ne déclare rien tant qu’aucune condition n’est remplie', () => {
    expect(judge(ALL, [lord('a'), lord('b')], 100, {}, T, END).outcome).toBeNull()
  })

  it('Domination : tous les autres sont vassaux, ou ont perdu leur capitale', () => {
    const lords = [lord('a'), lord('b', { suzerain: 'a' }), lord('c', { placed: false })]
    expect(judge(ALL, lords, 100, {}, T, END).outcome).toEqual({
      victory: 'domination',
      winners: ['A'],
    })
  })

  it('Alliance : une alliance complète réunit les trois quarts des capitales', () => {
    const lords = [
      lord('a', { allies: ['b'] }),
      lord('b', { allies: ['a'] }),
      lord('c', { suzerain: 'b' }),
      lord('d'),
    ]
    expect(judge(ALL, lords, 100, {}, T, END).outcome).toEqual({
      victory: 'alliance',
      winners: ['A', 'B'],
    })
  })

  it('Empire : il faut tenir le rang 24 h', () => {
    const lords = [lord('a', { nobility: 11 }), lord('b')]
    const first = judge(ALL, lords, 100, {}, T, END)
    expect(first.outcome).toBeNull()
    expect(first.claims.empire).toEqual({ a: T })
    // Rang perdu : la prétention s'efface.
    expect(judge(ALL, [lord('a'), lord('b')], 100, first.claims, T + 1, END).claims.empire).toBe(
      undefined,
    )
    const later = judge(ALL, lords, 100, first.claims, T + HOLD_MS, END)
    expect(later.outcome).toEqual({ victory: 'empire', winners: ['A'] })
  })

  it('Hégémonie et Prospérité', () => {
    const hegemon = [lord('a', { tiles: 50 }), lord('b')]
    const claims = judge(ALL, hegemon, 100, {}, T, END).claims
    expect(judge(ALL, hegemon, 100, claims, T + HOLD_MS, END).outcome?.victory).toBe('hegemony')
    expect(judge(ALL, [lord('a', { wonder: true })], 100, {}, T, END).outcome).toEqual({
      victory: 'prosperity',
      winners: ['A'],
    })
  })

  it('Prestige au terme ; sans lui, la partie finit sans vainqueur', () => {
    const lords = [lord('a', { score: 10 }), lord('b', { score: 30 })]
    expect(judge(ALL, lords, 100, {}, END, END).outcome).toEqual({
      victory: 'prestige',
      winners: ['B'],
    })
    expect(judge(['empire'], lords, 100, {}, END, END).outcome).toEqual({
      victory: 'time',
      winners: [],
    })
  })

  it('ne compte que les victoires choisies pour la partie', () => {
    const lords = [lord('a', { wonder: true }), lord('b')]
    expect(judge(['empire'], lords, 100, {}, T, END).outcome).toBeNull()
  })
})
