import { describe, expect, it } from 'vitest'
import { decide, evolve, replay, type VillageCommand, type VillageState } from './village'

const T0 = Date.UTC(2026, 0, 1)
const MINUTE = 60_000

/** Décide puis applique une commande supposée acceptée. */
function run(state: VillageState, command: VillageCommand, at: number) {
  const decision = decide(state, command, at)
  if (!decision.ok) throw new Error(decision.error.code)
  return { events: decision.events, state: decision.events.reduce(evolve, state) }
}

/** Village fondé, avec une armée, une terre tenue, une colonie et une expédition en route. */
function settledVillage(): VillageState {
  const state = replay([
    { type: 'VillageFounded', data: { name: 'Valombre', at: T0, home: { x: 10, y: 10 } } },
  ])
  return {
    ...state,
    army: { ...state.army, soldier: 5 },
    territory: { '11-10': { seq: 1, held: true, yield: { wood: 6 } } },
    colonies: {
      c1: {
        colonyId: 'c1',
        name: 'Bourg',
        tileId: '12-10',
        levels: { ...state.levels },
        foundedAt: T0,
      },
    },
    expeditions: {
      e1: {
        expeditionId: 'e1',
        tileId: '13-10',
        units: { soldier: 4 },
        at: T0,
        arrivesAt: T0 + MINUTE,
      },
    },
  }
}

describe('Nouvelle carte - village', () => {
  it('replace le village : terres, colonies et expéditions effacées, armée rentrée', () => {
    const before = settledVillage()
    const home = { x: 20, y: 20 }
    const { events, state } = run(
      before,
      { type: 'RelocateVillage', world: 1, seed: 42, home },
      T0 + 10 * MINUTE,
    )
    expect(events).toMatchObject([{ type: 'VillageRelocated', data: { world: 1, seed: 42, home } }])
    expect(state).toMatchObject({ world: 1, seed: 42, home, territory: {}, colonies: {} })
    expect(state.expeditions).toEqual({})
    // Les soldats de l'expédition rentrent ; ceux restés au village sont toujours là.
    expect(state.army.soldier).toBe(9)
    // La production de la terre tenue est acquise jusqu'au changement de carte.
    expect(state.stock.wood).toBeGreaterThan(before.stock.wood + 6 * 10 - 1)
  })

  it('ne replace pas deux fois un village sur la même carte', () => {
    const moved = run(
      settledVillage(),
      { type: 'RelocateVillage', world: 1, seed: 42, home: { x: 20, y: 20 } },
      T0,
    ).state
    const again = run(
      moved,
      { type: 'RelocateVillage', world: 1, seed: 42, home: { x: 5, y: 5 } },
      T0,
    )
    expect(again.events).toEqual([])
  })

  it("ignore l'annonce d'une case d'une carte précédente", () => {
    const moved = run(
      settledVillage(),
      { type: 'RelocateVillage', world: 1, seed: 42, home: { x: 20, y: 20 } },
      T0,
    ).state
    const update = {
      type: 'UpdateTile',
      tileId: '21-20',
      seq: 1,
      held: true,
      yield: { wood: 6 },
    } as const
    expect(run(moved, { ...update, world: 0 }, T0).events).toEqual([])
    expect(run(moved, { ...update, world: 1 }, T0).state.territory).toHaveProperty('21-20')
  })
})
