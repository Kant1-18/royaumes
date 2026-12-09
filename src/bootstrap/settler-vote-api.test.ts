import { describe, expect, it } from 'vitest'
import type { WorldMap } from '@/modules/map/contracts'
import {
  canEnter,
  type Hex,
  hexDistance,
  isClaimable,
  MAP_SIZE,
  type ResetVoteStatus,
  SETTLE_CLEARANCE,
  shortestPath,
  tileIdOf,
  type VillageView,
} from '@/modules/realm/contracts'
import { createEventStore, type NewEvent } from '@/platform/event-store/event-store'
import { createTestApi } from './testing'

type TestApi = Awaited<ReturnType<typeof createTestApi>>

// Joueur rival dont le village s'élève près de celui d'Alice (voir territory-api.test.ts).
const NINA = 'rival60'

async function villageOf(api: TestApi, player = 'alice'): Promise<VillageView> {
  return ((await (await api.get('/api/realm/village', player)).json()) as { view: VillageView })
    .view
}

/** Le village du joueur reçoit des ressources et des unités, comme s'il les avait gagnées. */
async function endow(api: TestApi, playerId: string, units: Record<string, number>) {
  const store = createEventStore(api.db)
  const stream = `village-${playerId}`
  const version = (await store.read(stream)).length
  const at = Date.UTC(2026, 0, 1)
  const resources = { wood: 50_000, stone: 50_000, food: 50_000, gold: 50_000, iron: 50_000 }
  const events = [
    { type: 'ResourcesDeposited', data: { transferId: `gift-${playerId}`, resources, at } },
    ...Object.entries(units).map(([unit, count]) => ({
      type: 'UnitsBought',
      data: { unit, count, cost: {}, at },
    })),
  ]
  await store.append(stream, version, events as unknown as NewEvent[])
}

/** Case libre et praticable, à la distance voulue de la case from, loin de la case away. */
function tileNear(from: Hex, min: number, max: number, away: Hex, clearance: number) {
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const hex = { x, y }
      const d = hexDistance(from, hex)
      if (d < min || d > max || hexDistance(away, hex) < clearance) continue
      if (!isClaimable(hex, 0) || !canEnter(hex, 0, 0)) continue
      if (shortestPath(from, hex, (h) => canEnter(h, 0, 0), 60)) return hex
    }
  }
  throw new Error('Aucune case')
}

describe('Colon', () => {
  it('fonde une colonie lointaine, gardée par son escorte', async () => {
    const api = await createTestApi()
    await api.post('/api/realm/village', { name: 'Valombre' })
    await api.post('/api/realm/village', { name: 'Brumeval' }, NINA)
    await endow(api, 'alice', { settler: 1, soldier: 4 })
    const alice = await villageOf(api)
    const nina = await villageOf(api, NINA)
    const target = tileNear(alice.home as Hex, 9, 14, nina.home as Hex, SETTLE_CLEARANCE + 2)
    const tileId = tileIdOf(target)

    // Le colon ne part ni en expédition, ni en raid.
    const refused = await api.post('/api/realm/village/expeditions', {
      tileId,
      units: { settler: 1 },
    })
    expect(refused.status).toBe(422)

    const woodBefore = alice.stock.wood
    const sent = await api.post('/api/realm/village/settlers', {
      tileId,
      name: 'Lointaine',
      units: { soldier: 3 },
    })
    expect(sent.status).toBe(201)
    const marching = ((await sent.json()) as { view: VillageView }).view
    expect(marching.army).toMatchObject({ settler: 0, soldier: 1 })
    expect(marching.expeditions).toMatchObject([
      { tileId, units: { settler: 1, soldier: 3 }, settle: { name: 'Lointaine' } },
    ])
    // Le coût de la colonie est payé au départ.
    expect(marching.stock.wood).toBeLessThan(woodBefore - 2_000)

    api.advance(15)
    const after = await villageOf(api)
    expect(after.expeditions).toEqual([])
    expect(after.colonies).toMatchObject([{ name: 'Lointaine', tileId, garrison: { soldier: 3 } }])
    expect(after.reports[0]).toMatchObject({ tileId, outcome: 'victory', settle: true })
    const map = (await (await api.get('/api/map')).json()) as WorldMap
    expect(map.colonies).toMatchObject([{ tileId, playerId: 'alice', name: 'Lointaine' }])
  })

  it('rentre, et rend le coût, si un autre seigneur est trop proche', async () => {
    const api = await createTestApi()
    await api.post('/api/realm/village', { name: 'Valombre' })
    await api.post('/api/realm/village', { name: 'Brumeval' }, NINA)
    await endow(api, 'alice', { settler: 1, soldier: 2 })
    const alice = await villageOf(api)
    const nina = await villageOf(api, NINA)
    // Une case voisine du village de Nina.
    const near = (nina.home as Hex).x
    const target = [1, 2]
      .flatMap((d) => [
        { x: near + d, y: (nina.home as Hex).y },
        { x: near - d, y: (nina.home as Hex).y },
      ])
      .find((hex) => isClaimable(hex, 0)) as Hex
    const tileId = tileIdOf(target)
    const sent = await api.post('/api/realm/village/settlers', {
      tileId,
      name: 'Trop près',
      units: { soldier: 2 },
    })
    expect(sent.status).toBe(201)

    api.advance(30)
    const after = await villageOf(api)
    expect(after.colonies).toEqual([])
    expect(after.expeditions).toEqual([])
    expect(after.reports[0]).toMatchObject({ tileId, outcome: 'defeat', settle: true })
    // Le coût est rendu, et le colon rentre avec son escorte.
    expect(after.stock.wood).toBeGreaterThan(alice.stock.wood - 1)
    api.advance(30)
    expect((await villageOf(api)).army).toMatchObject({ settler: 1, soldier: 2 })
  })
})

describe('Vote pour une nouvelle carte', () => {
  it('tire la carte quand plus de la moitié des joueurs ont voté', async () => {
    const api = await createTestApi()
    for (const [player, name] of [
      ['alice', 'Valombre'],
      ['bob', 'Brumeval'],
      ['carol', 'Cendrelac'],
    ] as const) {
      await api.post('/api/realm/village', { name }, player)
    }
    const status = async (player = 'alice') =>
      (await (await api.get('/api/realm/world/vote', player)).json()) as ResetVoteStatus
    const vote = async (player: string, value: boolean) =>
      (await (
        await api.post('/api/realm/world/vote', { vote: value }, player)
      ).json()) as ResetVoteStatus

    expect(await status()).toMatchObject({ votes: 0, players: 3, needed: 2, mine: false })
    // Alice ouvre le vote ; Bob le voit, sans y avoir pris part.
    expect(await vote('alice', true)).toMatchObject({ votes: 1, mine: true, reset: false })
    expect(await status('bob')).toMatchObject({ votes: 1, mine: false })
    // Un vote compte une fois, et se retire.
    expect(await vote('alice', true)).toMatchObject({ votes: 1 })
    expect(await vote('alice', false)).toMatchObject({ votes: 0, mine: false })
    await vote('alice', true)

    // Bob fait la majorité : la carte est tirée, et les votes s'effacent.
    expect(await vote('bob', true)).toMatchObject({ reset: true, votes: 0, mine: false })
    expect(((await (await api.get('/api/realm/world')).json()) as { world: number }).world).toBe(1)
    expect(await villageOf(api, 'carol')).toMatchObject({ world: 1, unplaced: true })
  })
})
