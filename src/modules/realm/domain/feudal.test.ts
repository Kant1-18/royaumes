import { describe, expect, it } from 'vitest'
import {
  ALMS_PIETY,
  CARD_MS,
  CASTLE_PRESTIGE,
  DISMISS_PRESTIGE,
  PRESTIGE,
  SECESSION_LOYALTY,
} from './feudal'
import { decide, evolve, initialState, ratesOf, toView, type VillageState } from './village'
import { CONTINENT_SEED_BASE, type Hex, tileIdOf, villageSites } from './world'

const T0 = Date.UTC(2026, 0, 1)
const H = 3_600_000
const SEED = CONTINENT_SEED_BASE + 4242
const HOME: Hex = villageSites(SEED)[40] as Hex
const RICH = { wood: 1e6, stone: 1e6, gold: 1e6, food: 1e6, iron: 1e6 }

function apply(state: VillageState, decision: ReturnType<typeof decide>) {
  if (!decision.ok) throw new Error(decision.error.code)
  return decision.events.reduce(evolve, state)
}

/** Capitale des règles féodales, unifiée, riche, au titre donné. */
function lord(rank = 6): VillageState {
  const state = apply(
    initialState,
    decide(
      initialState,
      { type: 'FoundVillage', name: 'Valombre', home: HOME, world: 1, seed: SEED, civ: true },
      T0,
    ),
  )
  // Une terre qui produit du bois, pour mesurer les majorations de la production.
  const territory = { 'x-y': { seq: 1, held: true, unified: true as const, yield: { wood: 10 } } }
  return { ...state, stock: { ...RICH }, territory, villageUnified: true, villageStage: 2, rank }
}

/** Le seigneur prend un bourg : un gouverneur y est nommé. */
function withBorough(state: VillageState, at = T0, id = 'bourg-1'): VillageState {
  return evolve(state, {
    type: 'ColonyConquered',
    data: { colonyId: id, name: 'Sombreval', tileId: tileIdOf({ x: 3, y: 3 }), garrison: {}, at },
  })
}

describe('Règles féodales : prestige et piété', () => {
  it('l’unification et le festin rapportent du prestige, inscrit au journal', () => {
    let state = lord()
    state = evolve(state, {
      type: 'SiteUnified',
      data: { unificationId: 'u', site: tileIdOf(HOME), kind: 'village', rank: 2, at: T0 + 1 },
    })
    state = apply(state, decide(state, { type: 'TakeDecision', decision: 'feast' }, T0 + 2))
    const view = toView(state, T0 + 3)
    expect(view.feudal?.prestige).toBe(PRESTIGE.unified + PRESTIGE.feast)
    expect(view.feudal?.ledger.map((l) => l.reason)).toEqual(['Grand festin', 'Unification'])
  })

  it('l’aumône donne de la piété ; le château coûte du prestige et ne se bâtit qu’une fois', () => {
    let state = lord(1)
    state = apply(state, decide(state, { type: 'TakeDecision', decision: 'alms' }, T0))
    expect(state.piety).toBeGreaterThanOrEqual(ALMS_PIETY)
    expect(decide(state, { type: 'TakeDecision', decision: 'castle' }, T0)).toMatchObject({
      ok: false,
      error: { code: 'NOT_ENOUGH_PRESTIGE' },
    })
    state = { ...state, prestige: CASTLE_PRESTIGE }
    const wall = state.levels.wall
    state = apply(state, decide(state, { type: 'TakeDecision', decision: 'castle' }, T0))
    expect(state.castle).toBe(true)
    expect(state.levels.wall).toBe(wall + 1)
    expect(state.prestige).toBe(0)
    expect(decide(state, { type: 'TakeDecision', decision: 'castle' }, T0)).toMatchObject({
      ok: false,
      error: { code: 'DECISION_DONE' },
    })
  })

  it('le couronnement demande le titre de roi et de la piété, et majore la production', () => {
    let state = lord(5)
    expect(decide(state, { type: 'TakeDecision', decision: 'coronation' }, T0)).toMatchObject({
      ok: false,
      error: { code: 'TITLE_REQUIRED' },
    })
    state = { ...lord(6), piety: 600 }
    const before = ratesOf(state).wood
    state = apply(state, decide(state, { type: 'TakeDecision', decision: 'coronation' }, T0))
    expect(state.crowned).toBe(true)
    expect(ratesOf(state).wood).toBeCloseTo(before * 1.1)
  })

  it('le pèlerinage baisse la production pendant l’absence du seigneur', () => {
    let state = lord()
    state = apply(state, decide(state, { type: 'TakeDecision', decision: 'pilgrimage' }, T0))
    const during = toView(state, T0 + H).ratesPerMinute.wood
    const after = toView(state, T0 + 13 * H).ratesPerMinute.wood
    expect(during).toBeCloseTo(after * 0.8)
  })

  it('un autre module dépense du prestige, et ne le peut pas au-delà de ce qu’il y a', () => {
    const state = { ...lord(), prestige: 50 }
    const refused = decide(
      state,
      { type: 'AdjustStanding', prestige: -100, reason: 'Revendication', strict: true },
      T0,
    )
    expect(refused).toMatchObject({ ok: false, error: { code: 'NOT_ENOUGH_PRESTIGE' } })
    const paid = apply(
      state,
      decide(state, { type: 'AdjustStanding', prestige: -40, reason: 'Revendication' }, T0),
    )
    expect(paid.prestige).toBe(10)
  })
})

describe('Règles féodales : gouverneurs et conseil', () => {
  it('chaque bourg reçoit un gouverneur, dont la loyauté tend vers son équilibre', () => {
    const state = withBorough(lord())
    const view = toView(state, T0 + 48 * H)
    const governor = view.feudal?.governors[0]?.governor
    expect(governor?.name).toBeTruthy()
    expect(governor?.traits.length).toBeGreaterThan(0)
    expect(governor?.loyalty).toBe(governor?.target)
  })

  it('un siège au conseil donne son bonus, et le renvoi d’un gouverneur coûte du prestige', () => {
    let state: VillageState = { ...withBorough(lord()), prestige: DISMISS_PRESTIGE }
    const before = ratesOf(state).wood
    state = apply(
      state,
      decide(state, { type: 'AppointCouncillor', seat: 'steward', colonyId: 'bourg-1' }, T0),
    )
    expect(ratesOf(state).wood).toBeGreaterThan(before)
    const name = state.colonies['bourg-1']?.governor?.name
    state = apply(state, decide(state, { type: 'DismissGovernor', colonyId: 'bourg-1' }, T0 + 1))
    expect(state.prestige).toBe(0)
    expect(state.colonies['bourg-1']?.governor?.at).toBe(T0 + 1)
    expect(state.colonies['bourg-1']?.governor?.name).toBeDefined()
    expect(name).toBeDefined()
  })

  it('un gouverneur déloyal fait sécession ; la révolte matée, un autre est nommé', () => {
    let state = withBorough(lord())
    const colony = state.colonies['bourg-1']
    if (!colony?.governor) throw new Error('gouverneur')
    state = {
      ...state,
      prestige: -2000,
      colonies: {
        ...state.colonies,
        'bourg-1': { ...colony, governor: { ...colony.governor, loyalty: SECESSION_LOYALTY - 5 } },
      },
    }
    state = apply(state, decide(state, { type: 'FeudalTick', rolls: [0], cardId: 'c' }, T0 + 1))
    expect(state.colonies['bourg-1']?.revolt).toBeDefined()
    expect(state.colonies['bourg-1']?.governor).toBeUndefined()
    // La production baisse tant que dure la sécession.
    expect(
      decide(state, { type: 'AppointCouncillor', seat: 'marshal', colonyId: 'bourg-1' }, T0),
    ).toMatchObject({ ok: false, error: { code: 'GOVERNOR_NOT_FOUND' } })
    state = { ...state, army: { ...state.army, champion: 500 } }
    state = apply(
      state,
      decide(state, { type: 'QuellRevolt', colonyId: 'bourg-1', units: { champion: 500 } }, T0 + 2),
    )
    expect(state.colonies['bourg-1']?.revolt).toBeUndefined()
    expect(state.colonies['bourg-1']?.governor).toBeDefined()
    expect(state.colonies['bourg-1']?.garrison?.champion).toBeGreaterThan(0)
  })
})

describe('Règles féodales : événements', () => {
  it('un événement se tire, se résout, et sans réponse son choix par défaut s’applique', () => {
    let state = lord()
    state = apply(state, decide(state, { type: 'FeudalTick', rolls: [0, 0], cardId: 'e1' }, T0))
    expect(state.card?.cardId).toBe('e1')
    const view = toView(state, T0)
    expect(view.feudal?.card?.choices.length).toBeGreaterThan(1)
    // Pas de second événement tant que le premier attend.
    const again = decide(state, { type: 'FeudalTick', rolls: [0, 0], cardId: 'e2' }, T0 + 1)
    expect(again).toEqual({ ok: true, events: [] })
    const answered = apply(
      state,
      decide(state, { type: 'ResolveCard', cardId: 'e1', choice: 0 }, T0 + 2),
    )
    expect(answered.card).toBeUndefined()
    const lapsed = apply(
      state,
      decide(state, { type: 'FeudalTick', rolls: [], cardId: 'x' }, T0 + CARD_MS),
    )
    expect(lapsed.card).toBeUndefined()
  })
})

describe('Règles féodales : cession d’un bourg', () => {
  it('le vaincu cède son bourg, le vainqueur le reçoit', () => {
    const loser = withBorough(lord())
    const site = tileIdOf({ x: 3, y: 3 })
    const after = apply(loser, decide(loser, { type: 'CedeBorough', site, to: 'autre' }, T0 + 1))
    expect(after.colonies['bourg-1']).toBeUndefined()
    const winner = lord()
    const got = apply(
      winner,
      decide(winner, { type: 'ReceiveBorough', cessionId: 'c1', site, name: 'Sombreval' }, T0 + 1),
    )
    expect(got.colonies.c1?.borough).toBe(true)
    expect(got.colonies.c1?.governor).toBeDefined()
  })
})
