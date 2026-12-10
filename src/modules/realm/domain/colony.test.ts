import { describe, expect, it } from 'vitest'
import { COLONY_BASE_COST, COLONY_COST_GROWTH } from './catalog'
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

  it('fait croître le coût de chaque colonie, sans en limiter le nombre', () => {
    expect(colonyCost(1).wood).toBe(Math.round((COLONY_BASE_COST.wood ?? 0) * COLONY_COST_GROWTH))
    const many: VillageState = {
      ...rich,
      colonies: Object.fromEntries(
        Array.from({ length: 8 }, (_, i) => [
          `c${i}`,
          { colonyId: `c${i}`, name: 'x', tileId: `${i}-0`, levels: rich.levels, foundedAt: T0 },
        ]),
      ),
    }
    expect(toView(many, T0).nextColonyCost).toEqual(colonyCost(8))
    const missing = found(many)
    expect(missing.ok || missing.error.code).not.toBe('COLONY_LIMIT')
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
    expect(ratesOf(state).stone).toBe(before + 2 * 10)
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

describe('Village - coût des colonies', () => {
  it('ne compte pas les bourgs conquis dans le coût de la colonie suivante', () => {
    const conquered: VillageEvent = {
      type: 'ColonyConquered',
      data: { colonyId: 'b1', name: 'Pris', tileId: '1-1', garrison: { soldier: 2 }, at: T0 },
    }
    const state = evolve(rich, conquered)
    expect(toView(state, T0).nextColonyCost).toEqual(colonyCost(0))
    const after = apply(state, found(state))
    expect(toView(after, T0).nextColonyCost).toEqual(colonyCost(1))
  })

  it("complète en or les ressources qui manquent, l'or restant à payer", () => {
    const poor: VillageState = {
      ...rich,
      stock: { wood: 1000, stone: 1500, food: 1000, iron: 0, gold: 5000 },
    }
    expect(found(poor)).toMatchObject({ ok: false, error: { code: 'INSUFFICIENT_RESOURCES' } })
    const decision = decide(
      poor,
      { type: 'FoundColony', colonyId: 'c1', name: 'Bourg', tileId: EDGE, withGold: true },
      T0,
    )
    // 500 bois à 0,3 or et 200 fer à 1 or : 350 or de plus que les 300 du coût.
    expect(decision).toMatchObject({
      ok: true,
      events: [
        {
          type: 'ColonyFounded',
          data: { cost: { wood: 1000, stone: 1500, food: 1000, gold: 650 } },
        },
      ],
    })
    const state = apply(poor, decision)
    expect(state.stock).toMatchObject({ wood: 0, stone: 0, food: 0, iron: 0, gold: 4350 })
  })

  it("refuse si l'or ne suffit pas à compléter", () => {
    const broke: VillageState = {
      ...rich,
      stock: { wood: 0, stone: 0, food: 0, iron: 0, gold: 50 },
    }
    const decision = decide(
      broke,
      { type: 'FoundColony', colonyId: 'c1', name: 'Bourg', tileId: EDGE, withGold: true },
      T0,
    )
    expect(decision).toMatchObject({ ok: false, error: { code: 'INSUFFICIENT_RESOURCES' } })
  })
})

describe('Village - noblesse et bourgs', () => {
  const unified = (state: VillageState, site: string, kind: 'village' | 'colony', rank: number) =>
    decide(
      state,
      { type: 'RecordUnification', unificationId: `u-${site}`, site, kind, rank, world: 0 },
      T0,
    )

  it('monte en rang à chaque unification, et fait de la colonie un bourg', () => {
    const walled: VillageState = {
      ...apply(rich, found(rich)),
      levels: { ...rich.levels, wall: 8 },
    }
    // Simple colonie : pas de rempart.
    expect(decide(walled, { type: 'UpgradeColony', colonyId: 'c1', building: 'wall' }, T0)).toEqual(
      { ok: false, error: { code: 'COLONY_NOT_FOUND' } },
    )

    const baron = apply(walled, unified(walled, tileIdOf(home), 'village', 1))
    expect(toView(baron, T0).rank).toBe(1)
    const viscount = apply(baron, unified(baron, EDGE, 'colony', 2))
    // Une annonce reçue deux fois ne compte qu'une fois.
    expect(unified(viscount, EDGE, 'colony', 2)).toEqual({ ok: true, events: [] })
    const view = toView(viscount, T0)
    expect(view.rank).toBe(2)
    expect(view.colonies[0]).toMatchObject({ borough: true, wall: { level: 0, cap: 4 } })

    // Le bourg bâtit son rempart, et se défend derrière lui avec l'armée du village.
    const walledBorough = apply(
      viscount,
      decide(viscount, { type: 'UpgradeColony', colonyId: 'c1', building: 'wall' }, T0),
    )
    expect(toView(walledBorough, T0).colonies[0]?.wall?.level).toBe(1)
    const raid = (site?: string) =>
      decide(
        walledBorough,
        {
          type: 'DefendRaid',
          raidId: 'r1',
          attackerId: 'bob',
          attackerName: 'Brumeval',
          units: { soldier: 12 },
          ...(site ? { site } : {}),
        },
        T0,
      )
    const atBorough = raid(EDGE)
    const atVillage = raid()
    if (!atBorough.ok || !atVillage.ok) throw new Error('bataille refusée')
    expect(atBorough.events[0]?.data).not.toEqual(atVillage.events[0]?.data)
  })

  it("ignore l'unification d'une autre carte", () => {
    const state = apply(rich, found(rich))
    expect(
      decide(
        state,
        {
          type: 'RecordUnification',
          unificationId: 'u1',
          site: EDGE,
          kind: 'colony',
          rank: 1,
          world: 3,
        },
        T0,
      ),
    ).toEqual({ ok: true, events: [] })
  })
})

describe('Village - conquête et garnisons de bourg', () => {
  /** Village riche, qui tient EDGE, y a fondé un bourg gardé par une garnison. */
  function withBorough(garrison: Record<string, number>): VillageState {
    const state = apply(rich, found(rich))
    const colony = state.colonies.c1
    if (!colony) throw new Error('colonie absente')
    return {
      ...state,
      rank: 2,
      colonies: { c1: { ...colony, borough: true, garrison } },
    }
  }
  const conquest = (state: VillageState, soldiers: number) =>
    decide(
      state,
      {
        type: 'DefendRaid',
        raidId: 'r1',
        attackerId: 'bob',
        attackerName: 'Brumeval',
        units: { soldier: soldiers },
        site: EDGE,
        conquest: true,
      },
      T0,
    )

  it('repousse une conquête avec sa seule garnison, sans toucher à l’armée', () => {
    const state = withBorough({ soldier: 20 })
    const after = apply(state, conquest(state, 30))
    expect(after.colonies.c1).toBeDefined()
    expect(after.army.soldier).toBe(rich.army.soldier)
    expect(after.reports[0]).toMatchObject({ role: 'defense', outcome: 'victory' })
  })

  it('perd le bourg et un titre devant une conquête victorieuse', () => {
    const state = withBorough({ soldier: 1 })
    const decision = conquest(state, 30)
    expect(decision.ok && decision.events.map((e) => e.type)).toEqual([
      'RaidDefended',
      'ColonyLost',
    ])
    const after = apply(state, decision)
    expect(after.colonies).toEqual({})
    expect(after.rank).toBe(1)
    expect(after.army.soldier).toBe(rich.army.soldier)
  })

  it('range les renforts dans la garnison, ou dans l’armée si le bourg est perdu', () => {
    const state = withBorough({ soldier: 1 })
    const arrive = (s: VillageState) =>
      apply(
        s,
        decide(
          s,
          { type: 'RecordGarrison', expeditionId: 'g1', site: EDGE, units: { soldier: 4 } },
          T0,
        ),
      )
    expect(arrive(state).colonies.c1?.garrison).toEqual({ soldier: 5 })
    const lost = { ...state, colonies: {} }
    expect(arrive(lost).army.soldier).toBe(rich.army.soldier + 4)
  })

  it('porte les expéditions à deux cases autour des terres unifiées', () => {
    const far = findTile(
      (hex) => hexDistance(home, hex) === EXPEDITION_RANGE + 2 && hexDistance(edge, hex) === 2,
    )
    const send = (state: VillageState) =>
      decide(
        state,
        {
          type: 'SendExpedition',
          expeditionId: 'e1',
          playerId: 'alice',
          tileId: tileIdOf(far),
          units: { soldier: 1, sapper: 2 },
        },
        T0,
      )
    const armed = { ...rich, army: { ...rich.army, sapper: 2 } }
    expect(send(armed)).toMatchObject({ ok: false, error: { code: 'TILE_OUT_OF_RANGE' } })
    const unified: VillageState = {
      ...armed,
      territory: { [EDGE]: { seq: 2, held: true, yield: {}, unified: true } },
    }
    expect(send(unified)).toMatchObject({ ok: true })
  })
})

describe('Village - rappel de garnison', () => {
  it('rend aussitôt la garnison du bourg à l’armée', () => {
    const state = apply(rich, found(rich))
    const colony = state.colonies.c1
    if (!colony) throw new Error('colonie absente')
    const borough: VillageState = {
      ...state,
      colonies: { c1: { ...colony, borough: true, garrison: { soldier: 4 } } },
    }
    const after = apply(
      borough,
      decide(borough, { type: 'RecallGarrison', colonyId: 'c1', returnId: 'g1' }, T0),
    )
    expect(after.army.soldier).toBe(rich.army.soldier + 4)
    expect(after.colonies.c1?.garrison).toEqual({})
  })
})
