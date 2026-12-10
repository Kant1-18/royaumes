import { describe, expect, it } from 'vitest'
import { decide, evolve, replay, type VillageEvent, type VillageState } from './village'
import {
  canEnter,
  type Hex,
  hexDistance,
  isClaimable,
  isValidPath,
  neighbours,
  SAPPERS_REQUIRED,
  shortestPath,
  TERRAIN_YIELD,
  terrainOf,
  tileIdOf,
} from './world'

const T0 = Date.UTC(2026, 0, 1)

/** Première case de la carte d'origine qui porte ce terrain, loin des bords. */
function findTerrain(terrain: string): Hex {
  for (let y = 3; y < 37; y++) {
    for (let x = 3; x < 37; x++) if (terrainOf({ x, y }) === terrain) return { x, y }
  }
  throw new Error(`Aucune case ${terrain}`)
}

describe('Terrains', () => {
  it('rend les plaines occupables, et la montagne plus riche en pierre, avec du fer', () => {
    expect(isClaimable(findTerrain('plains'))).toBe(true)
    expect(TERRAIN_YIELD.mountain.stone ?? 0).toBeGreaterThan(TERRAIN_YIELD.hills.stone ?? 0)
    expect(TERRAIN_YIELD.mountain.iron ?? 0).toBeGreaterThan(0)
  })

  it("réserve la montagne aux armées d'au moins deux sapeurs, et ferme l'eau à toutes", () => {
    const mountain = findTerrain('mountain')
    expect(SAPPERS_REQUIRED.mountain).toBe(2)
    expect(canEnter(mountain, 1)).toBe(false)
    expect(canEnter(mountain, 2)).toBe(true)
    expect(canEnter(findTerrain('water'), 10)).toBe(false)
  })
})

describe('Chemins', () => {
  it('donne six voisins à une case, tous à un pas', () => {
    const hex = { x: 10, y: 11 }
    expect(neighbours(hex)).toHaveLength(6)
    for (const n of neighbours(hex)) expect(hexDistance(hex, n)).toBe(1)
  })

  it("trouve un plus court chemin qui n'entre que sur des cases franchissables", () => {
    const from = { x: 5, y: 5 }
    const to = { x: 12, y: 9 }
    const path = shortestPath(from, to, (h) => canEnter(h, 0))
    expect(path).not.toBeNull()
    if (!path) return
    expect(path.at(-1)).toEqual(to)
    expect(isValidPath(from, path, 0, 20)).toBe(true)
    for (const step of path) expect(canEnter(step, 0)).toBe(true)
  })

  it('refuse un chemin qui saute une case, repasse par une case ou dépasse la longueur', () => {
    const from = { x: 10, y: 10 }
    const path = shortestPath(from, { x: 14, y: 10 }, () => true) as Hex[]
    expect(isValidPath(from, path, 99, 20)).toBe(true)
    expect(isValidPath(from, [{ x: 12, y: 10 }], 99, 20)).toBe(false)
    expect(isValidPath(from, [path[0] as Hex, from], 99, 20)).toBe(false)
    expect(isValidPath(from, path, 99, 1)).toBe(false)
  })
})

describe('Village - marche et rappel', () => {
  const home = { x: 20, y: 20 }
  const founded: VillageEvent = { type: 'VillageFounded', data: { name: 'Valombre', at: T0, home } }
  const village: VillageState = (() => {
    const state = replay([founded])
    return { ...state, army: { ...state.army, soldier: 5, sapper: 3 } }
  })()

  /** Case occupable, franchissable sans sapeur, à deux ou trois pas du village. */
  const target = (() => {
    for (let y = 17; y < 24; y++) {
      for (let x = 17; x < 24; x++) {
        const hex = { x, y }
        const d = hexDistance(home, hex)
        if (d >= 2 && d <= 3 && isClaimable(hex) && canEnter(hex, 0)) {
          const path = shortestPath(home, hex, (h) => canEnter(h, 0))
          if (path && path.length === d) return { hex, path }
        }
      }
    }
    throw new Error('Aucune case')
  })()

  const send = (path?: string[], units: Record<string, number> = { soldier: 2 }) =>
    decide(
      village,
      {
        type: 'SendExpedition',
        expeditionId: 'e1',
        playerId: 'alice',
        tileId: tileIdOf(target.hex),
        units,
        path,
      },
      T0,
    )

  it('suit le chemin tracé, et règle la durée sur le nombre de pas', () => {
    const decision = send(target.path.map(tileIdOf))
    expect(decision.ok).toBe(true)
    if (!decision.ok) return
    const [sent] = decision.events
    expect(sent).toMatchObject({
      type: 'ExpeditionSent',
      data: { path: target.path.map(tileIdOf) },
    })
    if (sent?.type !== 'ExpeditionSent') return
    expect(sent.data.arrivesAt - T0).toBe((sent.data.stepMs ?? 0) * target.path.length)
  })

  it('trace le plus court chemin quand le joueur ne le donne pas', () => {
    const decision = send()
    expect(decision).toMatchObject({ ok: true, events: [{ data: { path: expect.any(Array) } }] })
  })

  it('refuse un chemin qui ne part pas du village ou saute une case', () => {
    expect(send([tileIdOf(target.hex)])).toEqual({ ok: false, error: { code: 'INVALID_PATH' } })
  })

  it('exige deux sapeurs pour viser une montagne', () => {
    const mountain = findTerrain('mountain')
    const decision = decide(
      village,
      {
        type: 'SendExpedition',
        expeditionId: 'e2',
        playerId: 'alice',
        tileId: tileIdOf(mountain),
        units: { soldier: 2, sapper: 1 },
      },
      T0,
    )
    expect(decision).toMatchObject({ ok: false, error: { code: 'SAPPERS_REQUIRED', count: 2 } })
  })

  it("marque l'expédition rappelée, puis la clôt au retour de ses troupes", () => {
    const sent = send(target.path.map(tileIdOf))
    if (!sent.ok) throw new Error('envoi refusé')
    let state = sent.events.reduce(evolve, village)
    expect(state.army.soldier).toBe(3)
    const recall = decide(
      state,
      { type: 'RecordRecall', expeditionId: 'e1', returnsAt: T0 + 5_000 },
      T0 + 2_000,
    )
    if (!recall.ok) throw new Error('rappel refusé')
    state = recall.events.reduce(evolve, state)
    expect(state.expeditions.e1).toMatchObject({ recalledAt: T0 + 2_000, returnsAt: T0 + 5_000 })
    // Un second rappel ne change rien.
    expect(decide(state, { type: 'RecordRecall', expeditionId: 'e1', returnsAt: 1 }, T0)).toEqual({
      ok: true,
      events: [],
    })
    const back = decide(
      state,
      { type: 'ReturnUnits', returnId: 'e1:recall', units: { soldier: 2 } },
      T0 + 5_000,
    )
    if (!back.ok) throw new Error('retour refusé')
    state = back.events.reduce(evolve, state)
    expect(state.expeditions).toEqual({})
    expect(state.army.soldier).toBe(5)
  })

  it('fait marcher un raid sur un chemin, aller et retour, et le rappelle', () => {
    const target = { x: 26, y: 20 }
    const raid = decide(
      village,
      {
        type: 'LaunchRaid',
        raidId: 'r1',
        attackerId: 'alice',
        targetId: 'bob',
        targetName: 'Rochebrune',
        targetHome: target,
        units: { soldier: 2 },
      },
      T0,
    )
    if (!raid.ok) throw new Error(raid.error.code)
    const [launched] = raid.events
    if (launched?.type !== 'RaidLaunched') throw new Error('pas de départ')
    const steps = launched.data.path ?? []
    expect(steps.at(-1)).toBe(tileIdOf(target))
    const travel = (launched.data.stepMs ?? 0) * steps.length
    expect(launched.data.arrivesAt - T0).toBe(travel)
    expect(launched.data.returnsAt - T0).toBe(2 * travel)

    let state = raid.events.reduce(evolve, village)
    const recall = decide(
      state,
      { type: 'RecordRecall', expeditionId: 'r1', returnsAt: T0 + 9_000 },
      T0 + 4_000,
    )
    if (!recall.ok) throw new Error('rappel refusé')
    state = recall.events.reduce(evolve, state)
    expect(state.campaigns.r1).toMatchObject({ recalledAt: T0 + 4_000, returnsAt: T0 + 9_000 })
    const back = decide(
      state,
      { type: 'ReturnUnits', returnId: 'r1:recall', units: { soldier: 2 } },
      T0 + 9_000,
    )
    if (!back.ok) throw new Error('retour refusé')
    state = back.events.reduce(evolve, state)
    expect(state.campaigns).toEqual({})
    expect(state.army.soldier).toBe(5)
  })
})

describe('Chemin tracé : longueur', () => {
  it('ne compte pas les pas sur les terres du joueur', () => {
    // Une ligne de 13 cases franchissables, à côté d'un point de départ.
    let from: Hex | null = null
    for (let y = 2; y < 30 && !from; y += 2) {
      for (let x = 2; x < 30 && !from; x++) {
        const line = Array.from({ length: 13 }, (_, i) => ({ x: x + 1 + i, y }))
        if ([{ x, y }, ...line].every((h) => canEnter(h, 0))) from = { x, y }
      }
    }
    if (!from) throw new Error('aucune ligne franchissable')
    const start = from
    const path = Array.from({ length: 13 }, (_, i) => ({ x: start.x + 1 + i, y: start.y }))
    expect(isValidPath(start, path, 0, 12)).toBe(false)
    // Les quatre premières cases sont au joueur : neuf pas comptent, sous la limite.
    const mine = new Set(path.slice(0, 4).map(tileIdOf))
    expect(isValidPath(start, path, 0, 12, 0, false, (id) => mine.has(id))).toBe(true)
  })
})
