import { describe, expect, it } from 'vitest'
import { MAP_SIZE, MILITIA_DEFENSE } from './catalog'
import {
  decide,
  evolve,
  replay,
  toView,
  type VillageCommand,
  type VillageEvent,
  type VillageState,
} from './village'
import { attackOf, coordinatesOf, defenseOf, effectiveWall, fight, NO_ARMY, travelMs } from './war'

const T0 = Date.UTC(2026, 0, 1)
const MINUTE = 60_000

const founded = (name: string, at = T0): VillageEvent => ({
  type: 'VillageFounded',
  data: { name, at },
})

/** Bâtiment porté à un niveau, sans coût : prépare l'état d'un test. */
const built = (building: 'barracks' | 'wall' | 'farm', toLevel: number): VillageEvent => ({
  type: 'BuildingUpgraded',
  data: { building, toLevel, cost: {}, at: T0 },
})

/** Unités déjà entraînées à T0, sans coût : prépare l'armée d'un test. */
const trained = (unit: 'soldier' | 'archer' | 'knight', count: number): VillageEvent => ({
  type: 'UnitsTrainingStarted',
  data: { unit, count, cost: {}, readyAt: T0, at: T0 },
})

/** Applique une commande acceptée, et renvoie ses événements. */
function eventsOf(state: VillageState, command: VillageCommand, now: number) {
  const decision = decide(state, command, now)
  if (!decision.ok) throw new Error(decision.error.code)
  return decision.events
}

describe('Village - entraînement des unités', () => {
  it('exige une caserne du niveau requis', () => {
    const state = replay([founded('Valombre')])
    expect(decide(state, { type: 'TrainUnits', unit: 'soldier', count: 1 }, T0)).toEqual({
      ok: false,
      error: { code: 'BARRACKS_REQUIRED', unit: 'soldier', level: 1 },
    })
    const withBarracks = replay([founded('Valombre'), built('barracks', 1)])
    expect(decide(withBarracks, { type: 'TrainUnits', unit: 'knight', count: 1 }, T0)).toEqual({
      ok: false,
      error: { code: 'BARRACKS_REQUIRED', unit: 'knight', level: 6 },
    })
  })

  it("fait payer l'entraînement, puis ajoute les unités à l'armée à leur échéance", () => {
    // Une ferme au niveau 5 produit 60 nourriture par minute : 600 en dix minutes.
    const start = replay([founded('Valombre'), built('barracks', 1), built('farm', 5)])
    const state = { ...start, stock: { ...start.stock, iron: 100 } }
    const now = T0 + 10 * MINUTE
    const events = eventsOf(state, { type: 'TrainUnits', unit: 'soldier', count: 3 }, now)
    expect(events).toEqual([
      {
        type: 'UnitsTrainingStarted',
        data: {
          unit: 'soldier',
          count: 3,
          cost: { food: 60, wood: 30, iron: 15 },
          readyAt: now + 36_000,
          at: now,
        },
      },
    ])
    const after = events.reduce(evolve, state)
    expect(toView(after, now).army.soldier).toBe(0)
    expect(toView(after, now + 35_999).army.soldier).toBe(0)
    expect(toView(after, now + 36_000).army.soldier).toBe(3)
    expect(toView(after, now).stock.food).toBe(600 - 60)
  })

  it('entraîne chaque unité dans sa propre file, en parallèle des autres', () => {
    const start = replay([founded('Valombre'), built('barracks', 3), built('farm', 10)])
    let state = { ...start, stock: { ...start.stock, iron: 100, wood: 1000, gold: 1000 } }
    const now = T0 + 10 * MINUTE
    for (const command of [
      { type: 'TrainUnits', unit: 'soldier', count: 1 },
      { type: 'TrainUnits', unit: 'archer', count: 1 },
      { type: 'TrainUnits', unit: 'soldier', count: 1 },
    ] as const) {
      state = eventsOf(state, command, now).reduce(evolve, state)
    }
    // Caserne niveau 3 : durées divisées par 1,2. L'archer part aussitôt, sans attendre le
    // fantassin ; le second fantassin attend le premier.
    const soldier = Math.round(12_000 / 1.2)
    const archer = Math.round(18_000 / 1.2)
    expect(state.training.map((batch) => [batch.unit, batch.readyAt])).toEqual([
      ['soldier', now + soldier],
      ['archer', now + archer],
      ['soldier', now + 2 * soldier],
    ])

    // Terminer en or le premier fantassin avance le second, pas l'archer.
    const hastened = eventsOf(
      state,
      { type: 'HastenTraining', readyAt: now + soldier, unit: 'soldier' },
      now,
    ).reduce(evolve, state)
    expect(hastened.training.map((batch) => [batch.unit, batch.readyAt])).toEqual([
      ['archer', now + archer],
      ['soldier', now + soldier],
    ])
  })

  it('refuse un nombre invalide, et indique les ressources manquantes', () => {
    const state = replay([founded('Valombre'), built('barracks', 1)])
    expect(decide(state, { type: 'TrainUnits', unit: 'soldier', count: 0 }, T0)).toEqual({
      ok: false,
      error: { code: 'INVALID_COUNT', max: 500 },
    })
    expect(decide(state, { type: 'TrainUnits', unit: 'soldier', count: 2 }, T0)).toEqual({
      ok: false,
      error: { code: 'INSUFFICIENT_RESOURCES', missing: { food: 40, iron: 10 } },
    })
  })
})

describe('Guerre - carte et trajets', () => {
  it("place chaque village à une position fixe, à l'intérieur de la carte", () => {
    for (const id of ['alice', 'bob', 'carol', 'f3b1c0e2-7d4a-4c1b-9a0e-1234567890ab']) {
      const { x, y } = coordinatesOf(id)
      expect(coordinatesOf(id)).toEqual({ x, y })
      expect(x).toBeGreaterThanOrEqual(1)
      expect(y).toBeGreaterThanOrEqual(1)
      expect(x).toBeLessThan(MAP_SIZE - 1)
      expect(y).toBeLessThan(MAP_SIZE - 1)
    }
  })

  it("avance au pas de l'unité la plus lente, sans descendre sous la durée minimale", () => {
    const knights = travelMs({ knight: 5 }, 'alice', 'bob')
    const mixed = travelMs({ knight: 5, soldier: 1 }, 'alice', 'bob')
    expect(mixed).toBeGreaterThanOrEqual(knights)
    expect(travelMs({ soldier: 1 }, 'alice', 'alice')).toBe(20_000)
  })
})

describe('Guerre - bataille', () => {
  it('défend un village sans armée par sa milice', () => {
    expect(defenseOf(NO_ARMY, 0)).toBe(MILITIA_DEFENSE)
    // Trois soldats (30 d'attaque) ne viennent pas à bout de la milice (40).
    const outcome = fight({ soldier: 3 }, NO_ARMY, 0, { ...emptyStock, wood: 1000 })
    expect(outcome).toEqual({
      victory: false,
      attackerLosses: { ...NO_ARMY, soldier: 3 },
      defenderLosses: NO_ARMY,
      loot: {},
    })
  })

  it('pille le stock du vaincu, dans la limite de la charge des survivants', () => {
    // 10 chevaliers : 280 d'attaque contre 40 ; pertes : (40/280)^1,5 = 5 % soit 1 chevalier.
    const outcome = fight({ knight: 10 }, NO_ARMY, 0, { ...emptyStock, wood: 1000, stone: 3000 })
    expect(outcome.victory).toBe(true)
    expect(outcome.attackerLosses.knight).toBe(1)
    // 9 survivants portent 360 ; pillable : 300 bois et 900 pierre, soit 1200, réduit à 360.
    expect(outcome.loot).toEqual({ wood: 90, stone: 270 })
  })

  it('renforce la défense par le rempart', () => {
    expect(defenseOf({ ...NO_ARMY, soldier: 10 }, 4)).toBeCloseTo(120 * 1.2 + 40 + 60)
  })
})

const emptyStock = { wood: 0, stone: 0, gold: 0, food: 0, iron: 0 }

describe('Guerre - attaque de village à village', () => {
  const alice = replay([founded('Valombre'), trained('knight', 10)])
  const bob = replay([founded('Rochebrune'), trained('soldier', 2)])
  const launch: VillageCommand = {
    type: 'LaunchRaid',
    raidId: 'r1',
    attackerId: 'alice',
    targetId: 'bob',
    targetName: 'Rochebrune',
    units: { knight: 6 },
  }

  it("refuse d'attaquer son propre village, un village inconnu, ou sans unités", () => {
    expect(decide(alice, { ...launch, targetId: 'alice' }, T0)).toEqual({
      ok: false,
      error: { code: 'CANNOT_ATTACK_SELF' },
    })
    expect(decide(alice, { ...launch, targetName: null }, T0)).toEqual({
      ok: false,
      error: { code: 'TARGET_NOT_FOUND' },
    })
    expect(decide(alice, { ...launch, units: { knight: 0 } }, T0)).toEqual({
      ok: false,
      error: { code: 'EMPTY_ARMY' },
    })
    expect(decide(alice, { ...launch, units: { knight: 12, soldier: 1 } }, T0)).toEqual({
      ok: false,
      error: { code: 'NOT_ENOUGH_UNITS', missing: { soldier: 1, knight: 2 } },
    })
  })

  it("fait partir l'armée, livre la bataille chez le défenseur, puis la ramène avec son butin", () => {
    // Départ : les chevaliers quittent le village d'Alice.
    const departure = eventsOf(alice, launch, T0)
    const travel = travelMs({ knight: 6 }, 'alice', 'bob')
    expect(departure[0]).toMatchObject({
      type: 'RaidLaunched',
      data: { arrivesAt: T0 + travel, returnsAt: T0 + 2 * travel },
    })
    const marching = departure.reduce(evolve, alice)
    expect(marching.army.knight).toBe(4)
    expect(toView(marching, T0).campaigns).toHaveLength(1)

    // Arrivée : Bob a produit 100 + 10 x 10 bois et 50 + 6 x 10 pierre en dix minutes.
    const arrival = T0 + 10 * MINUTE
    const battle = eventsOf(
      bob,
      {
        type: 'DefendRaid',
        raidId: 'r1',
        attackerId: 'alice',
        attackerName: 'Valombre',
        units: { knight: 6 },
      },
      arrival,
    )
    expect(battle).toHaveLength(1)
    const defended = battle.reduce(evolve, bob)
    expect(defended.army.soldier).toBe(0)
    expect(defended.reports[0]).toMatchObject({ role: 'defense', outcome: 'defeat' })
    expect(defended.stock.wood).toBe(250 - 75)

    // Une seconde remise du même message ne livre pas une seconde bataille.
    expect(
      decide(
        defended,
        {
          type: 'DefendRaid',
          raidId: 'r1',
          attackerId: 'alice',
          attackerName: 'Valombre',
          units: { knight: 6 },
        },
        arrival,
      ),
    ).toEqual({ ok: true, events: [] })

    // Retour : les survivants et le butin rejoignent le village d'Alice.
    const fought = battle[0]
    if (fought.type !== 'RaidDefended') throw new Error('bataille attendue')
    const back: VillageCommand = {
      type: 'ReturnRaid',
      raidId: 'r1',
      defenderId: 'bob',
      defenderName: 'Rochebrune',
      outcome: 'victory',
      survivors: { knight: 6 - fought.data.attackerLosses.knight },
      attackerLosses: fought.data.attackerLosses,
      defenderLosses: fought.data.defenderLosses,
      loot: fought.data.loot,
    }
    const home = eventsOf(marching, back, arrival + travel).reduce(evolve, marching)
    expect(home.army.knight).toBe(10 - fought.data.attackerLosses.knight)
    expect(home.campaigns).toEqual({})
    expect(home.reports[0]).toMatchObject({ role: 'attack', outcome: 'victory' })
    expect(Math.round(home.stock.wood - toView(marching, arrival + travel).stock.wood)).toBe(75)
    // Le retour, lui aussi, n'est enregistré qu'une fois.
    expect(decide(home, back, arrival + travel)).toEqual({ ok: true, events: [] })
  })
})

describe('Guerre - unités spéciales', () => {
  it('renforce une armée de ses seigneurs de guerre, dans la limite de trois', () => {
    expect(attackOf({ soldier: 10, warlord: 1 })).toBeCloseTo((100 + 40) * 1.1)
    expect(attackOf({ warlord: 5 })).toBeCloseTo(200 * 1.3)
    expect(defenseOf({ ...NO_ARMY, warlord: 1 }, 0)).toBeCloseTo(40 * 1.1 + MILITIA_DEFENSE)
  })

  it('abat un niveau de rempart par dizaine de sapeurs, jamais plus de la moitié', () => {
    expect(effectiveWall({ sapper: 9 }, 10)).toBe(10)
    expect(effectiveWall({ sapper: 30 }, 10)).toBe(7)
    expect(effectiveWall({ sapper: 300 }, 10)).toBe(5)
    expect(effectiveWall({ sapper: 300 }, 1)).toBe(1)
    // Un rempart de niveau 10 défend 40 + 150 = 190 : 5 berserkers (120) et 9 sapeurs (54)
    // échouent ; 50 sapeurs en abattent la moitié (115), et percent avec eux.
    const stock = { ...emptyStock, wood: 1000 }
    expect(fight({ berserker: 5, sapper: 9 }, NO_ARMY, 10, stock).victory).toBe(false)
    expect(fight({ berserker: 5, sapper: 50 }, NO_ARMY, 10, stock).victory).toBe(true)
  })
})

describe("Village - équipement des unités d'élite", () => {
  const start = replay([founded('Valombre'), built('barracks', 4), built('farm', 10)])
  const state = { ...start, stock: { ...start.stock, iron: 100 } }
  const now = T0 + 10 * MINUTE
  const train: VillageCommand = { type: 'TrainUnits', unit: 'berserker', count: 2, batchId: 'b1' }

  it("fait payer le lot, puis attend les objets forgés avant de l'entraîner", () => {
    const events = eventsOf(state, train, now)
    expect(events).toEqual([
      {
        type: 'EquipmentRequested',
        data: {
          batchId: 'b1',
          unit: 'berserker',
          count: 2,
          cost: { food: 60, iron: 20 },
          equipment: 'axe',
          at: now,
        },
      },
    ])
    const waiting = events.reduce(evolve, state)
    expect(toView(waiting, now).equipping).toMatchObject([{ batchId: 'b1', unit: 'berserker' }])
    expect(waiting.training).toEqual([])

    // Les haches retirées de l'atelier, le lot entre à la caserne sans être payé une seconde fois.
    const equip: VillageCommand = { type: 'RecordEquipment', batchId: 'b1', outcome: 'withdrawn' }
    const equipped = eventsOf(waiting, equip, now + 1000)
    expect(equipped).toMatchObject([
      {
        type: 'UnitsTrainingStarted',
        data: { unit: 'berserker', count: 2, cost: {}, batchId: 'b1' },
      },
    ])
    const training = equipped.reduce(evolve, waiting)
    expect(training.equipping).toEqual({})
    expect(training.training).toHaveLength(1)
    expect(toView(training, now).stock.iron).toBe(80)
    // Une réponse répétée n'entraîne pas un second lot.
    expect(decide(training, equip, now + 2000)).toEqual({ ok: true, events: [] })
  })

  it("rend les ressources quand l'atelier manque d'objets", () => {
    const waiting = eventsOf(state, train, now).reduce(evolve, state)
    const refused = eventsOf(
      waiting,
      { type: 'RecordEquipment', batchId: 'b1', outcome: 'refused', missing: 1 },
      now,
    ).reduce(evolve, waiting)
    expect(refused.equipping).toEqual({})
    expect(refused.training).toEqual([])
    expect(toView(refused, now).stock.iron).toBe(100)
    expect(refused.refusals).toMatchObject([{ unit: 'berserker', equipment: 'axe', missing: 1 }])
  })
})
