import { describe, expect, it } from 'vitest'
import { COLONY_BASE_COST, MAX_COLONIES } from './catalog'
import {
  colonyCap,
  colonyCost,
  decide,
  evolve,
  ratesOf,
  replay,
  toView,
  type VillageEvent,
  type VillageState,
} from './village'
import { coordinatesOf } from './war'
import { COLONY_RANGE, EXPEDITION_RANGE, hexDistance, isClaimable, tileIdOf } from './world'

const T0 = Date.UTC(2026, 0, 1)
const founded: VillageEvent = { type: 'VillageFounded', data: { name: 'Valombre', at: T0 } }
const home = coordinatesOf('alice')

/** Première case revendicable qui satisfait le test, en parcourant la carte. */
function findTile(test: (hex: { x: number; y: number }) => boolean) {
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const hex = { x, y }
      if (isClaimable(hex) && test(hex)) return hex
    }
  }
  throw new Error('Aucune case')
}

// Case tenue à la limite de la portée du village, et case au-delà, à portée de la colonie.
const edge = findTile((hex) => hexDistance(home, hex) === EXPEDITION_RANGE)
const beyond = findTile(
  (hex) => hexDistance(home, hex) > EXPEDITION_RANGE && hexDistance(edge, hex) <= COLONY_RANGE,
)
const EDGE = tileIdOf(edge)

/** Village riche, qui tient la case EDGE, avec une armée et des bâtiments développés. */
const rich: VillageState = {
  ...replay([founded]),
  stock: { wood: 1e6, stone: 1e6, gold: 1e6, food: 1e6, iron: 1e6 },
  asOf: T0,
  levels: { ...replay([founded]).levels, sawmill: 10, quarry: 4 },
  army: { ...replay([founded]).army, soldier: 10 },
  territory: { [EDGE]: { seq: 1, held: true, yield: {} } },
}

/** Applique une décision supposée acceptée. */
function apply(state: VillageState, decision: ReturnType<typeof decide>) {
  if (!decision.ok) throw new Error(decision.error.code)
  return decision.events.reduce(evolve, state)
}

const found = (state: VillageState, tileId = EDGE, colonyId = 'c1') =>
  decide(state, { type: 'FoundColony', colonyId, name: ' Bourg-Neuf ', tileId }, T0)

describe('Village - colonies', () => {
  it('fonde une colonie sur une case tenue, contre des ressources', () => {
    const state = apply(rich, found(rich))
    expect(state.stock.wood).toBe(1e6 - (COLONY_BASE_COST.wood ?? 0))
    expect(toView(state, T0).colonies).toMatchObject([
      { colonyId: 'c1', name: 'Bourg-Neuf', tileId: EDGE, caps: { sawmill: 5, quarry: 2 } },
    ])
  })

  it('refuse une case qui n’est pas tenue, ou déjà colonisée', () => {
    expect(found(rich, '0-0')).toEqual({ ok: false, error: { code: 'TILE_NOT_HELD' } })
    const state = apply(rich, found(rich))
    expect(found(state, EDGE, 'c2')).toEqual({
      ok: false,
      error: { code: 'TILE_ALREADY_SETTLED' },
    })
  })

  it('fait croître le coût, puis limite le nombre de colonies', () => {
    expect(colonyCost(1).wood).toBe((COLONY_BASE_COST.wood ?? 0) * 3)
    const many: VillageState = {
      ...rich,
      colonies: Object.fromEntries(
        Array.from({ length: MAX_COLONIES }, (_, i) => [
          `c${i}`,
          { colonyId: `c${i}`, name: 'x', tileId: `${i}-0`, levels: rich.levels, foundedAt: T0 },
        ]),
      ),
    }
    expect(found(many)).toEqual({ ok: false, error: { code: 'COLONY_LIMIT', max: MAX_COLONIES } })
  })

  it('plafonne ses bâtiments à la moitié du village principal, et produit', () => {
    let state = apply(rich, found(rich))
    const before = ratesOf(state).stone
    const upgrade = () =>
      decide(state, { type: 'UpgradeColony', colonyId: 'c1', building: 'quarry' }, T0)
    state = apply(state, upgrade())
    state = apply(state, upgrade())
    expect(colonyCap(rich.levels.quarry)).toBe(2)
    expect(upgrade()).toEqual({
      ok: false,
      error: { code: 'COLONY_LEVEL_CAP', building: 'quarry', max: 2 },
    })
    expect(ratesOf(state).stone).toBe(before + 2 * 6)
  })

  it('étend la portée des expéditions autour de la colonie', () => {
    const send = (state: VillageState) =>
      decide(
        state,
        {
          type: 'SendExpedition',
          expeditionId: 'e1',
          playerId: 'alice',
          tileId: tileIdOf(beyond),
          units: { soldier: 2 },
        },
        T0,
      )
    expect(send(rich)).toMatchObject({ ok: false, error: { code: 'TILE_OUT_OF_RANGE' } })
    const decision = send(apply(rich, found(rich)))
    expect(decision).toMatchObject({
      ok: true,
      events: [{ type: 'ExpeditionSent', data: { from: EDGE } }],
    })
  })
})
