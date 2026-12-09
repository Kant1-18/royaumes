import { describe, expect, it } from 'vitest'
import { decide, evolve, initialState, type Rules, type TileState } from './tile'

const T0 = Date.UTC(2026, 0, 1)

/** Règles simplifiées : le camp le plus nombreux l'emporte et perd la moitié de l'autre camp. */
const rules: Rules = {
  fight(attackers, defenders) {
    const a = attackers.soldier ?? 0
    const d = defenders.soldier ?? 0
    const victory = a > d
    return {
      victory,
      attackerLosses: { soldier: victory ? Math.floor(d / 2) : a },
      defenderLosses: { soldier: victory ? d : Math.floor(a / 2) },
    }
  },
}

const arrive = (expeditionId: string, playerId: string, soldier: number, blocked = false) =>
  ({
    type: 'Arrive',
    expeditionId,
    playerId,
    playerName: playerId === 'alice' ? 'Valombre' : 'Rochebrune',
    units: { soldier },
    blocked,
  }) as const

/** Décide puis applique une commande supposée acceptée. */
function run(state: TileState, command: Parameters<typeof decide>[1]) {
  const decision = decide(state, command, T0, rules)
  if (!decision.ok) throw new Error(decision.error.code)
  return { events: decision.events, state: decision.events.reduce(evolve, state) }
}

describe('Territoire - case', () => {
  it('occupe une case libre, puis la renforce sans changer son numéro', () => {
    const first = run(initialState, arrive('e1', 'alice', 3))
    expect(first.events).toMatchObject([{ type: 'TileOccupied', data: { claimed: true, seq: 1 } }])
    expect(first.state.owner).toEqual({ id: 'alice', name: 'Valombre' })

    const second = run(first.state, arrive('e2', 'alice', 2))
    expect(second.events).toMatchObject([
      { type: 'TileOccupied', data: { claimed: false, seq: 1 } },
    ])
    expect(second.state.garrison).toEqual({ soldier: 5 })
  })

  it('conquiert une case défendue par une garnison plus faible', () => {
    const held = run(initialState, arrive('e1', 'alice', 4)).state
    const { events, state } = run(held, arrive('e2', 'bob', 10))
    expect(events).toMatchObject([
      {
        type: 'TileConquered',
        data: { previousId: 'alice', garrison: { soldier: 8 }, seq: 2 },
      },
    ])
    expect(state.owner?.id).toBe('bob')
    expect(state.garrison).toEqual({ soldier: 8 })
  })

  it('repousse un assaut trop faible et affaiblit la garnison', () => {
    const held = run(initialState, arrive('e1', 'alice', 6)).state
    const { events, state } = run(held, arrive('e2', 'bob', 4))
    expect(events).toMatchObject([{ type: 'AssaultRepelled', data: { ownerId: 'alice' } }])
    expect(state.owner?.id).toBe('alice')
    expect(state.garrison).toEqual({ soldier: 4 })
  })

  it('libère la case traversée par un raid vainqueur, qui garde ses survivants', () => {
    const held = run(initialState, arrive('e1', 'alice', 4)).state
    const { events, state } = run(held, { ...arrive('r1', 'bob', 10), passing: true })
    expect(events).toMatchObject([
      { type: 'TileRaided', data: { previousId: 'alice', survivors: { soldier: 8 }, seq: 2 } },
    ])
    expect(state.owner).toBeNull()
    expect(state.garrison).toEqual({})

    const repelled = run(held, { ...arrive('r2', 'bob', 3), passing: true })
    expect(repelled.events).toMatchObject([{ type: 'AssaultRepelled', data: { passing: true } }])
  })

  it("bloque l'expédition qui vise un village", () => {
    const { events, state } = run(initialState, arrive('e1', 'alice', 3, true))
    expect(events).toMatchObject([{ type: 'ExpeditionBlocked', data: { units: { soldier: 3 } } }])
    expect(state.owner).toBeNull()
  })

  it('rappelle la garnison de son propriétaire seulement', () => {
    const held = run(initialState, arrive('e1', 'alice', 3)).state
    expect(decide(held, { type: 'Recall', playerId: 'bob', returnId: 'r1' }, T0, rules)).toEqual({
      ok: false,
      error: { code: 'NOT_OWNER' },
    })
    const { events, state } = run(held, { type: 'Recall', playerId: 'alice', returnId: 'r1' })
    expect(events).toMatchObject([
      { type: 'GarrisonRecalled', data: { units: { soldier: 3 }, seq: 2 } },
    ])
    expect(state.owner).toBeNull()
    expect(state.garrison).toEqual({})
  })

  it('ignore une expédition ou un rappel déjà traités', () => {
    const held = run(initialState, arrive('e1', 'alice', 3)).state
    expect(decide(held, arrive('e1', 'alice', 3), T0, rules)).toEqual({ ok: true, events: [] })
    const recalled = run(held, { type: 'Recall', playerId: 'alice', returnId: 'r1' }).state
    expect(
      decide(recalled, { type: 'Recall', playerId: 'alice', returnId: 'r1' }, T0, rules),
    ).toEqual({ ok: true, events: [] })
  })

  it('libère une case tenue à la nouvelle carte, et dissout sa garnison', () => {
    const held = run(initialState, arrive('e1', 'alice', 3)).state
    const cleared = run(held, { type: 'Clear', world: 1 })
    expect(cleared.events).toEqual([
      { type: 'TileCleared', data: { world: 1, seq: held.seq + 1, at: T0 } },
    ])
    expect(cleared.state).toMatchObject({ owner: null, garrison: {} })
    // Une case libre n'a rien à libérer.
    expect(run(cleared.state, { type: 'Clear', world: 1 }).events).toEqual([])
  })
})
