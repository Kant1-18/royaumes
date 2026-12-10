import { beforeEach, describe, expect, it } from 'vitest'
import {
  hexDistance,
  hexesWithin,
  hexOf,
  isClaimable,
  terrainOf,
  tileIdOf,
} from '@/modules/realm/contracts'
import { createTestDatabase, type Db } from '@/platform/db/client'
import { createEventStore, type EventStore } from '@/platform/event-store/event-store'
import { createDispatcher, type Message } from '@/platform/outbox/outbox'
import type { OwnedTile } from '../contracts'
import { headcount } from '../domain/tile'
import {
  createEventStoreMarchRepository,
  createEventStoreNobilityRepository,
  createEventStoreTileRepository,
} from '../infrastructure/event-store-tile-repository'
import { createTerritoryHandlers } from '../messages'
import type { Site, TerritoryReader, TileRepository } from './ports'
import { createTerritoryService } from './territory-service'

const T0 = Date.UTC(2026, 0, 1)
const HOME = '20-20'
const COLONY = '24-20'
const RIVAL = '20-25'

let db: Db
let store: EventStore
let repo: TileRepository
/** Messages adressés au Village, recueillis au lieu d'être traités. */
let realm: Message[]
/** Distribue la boîte d'envoi jusqu'à la vider. */
let drain: () => Promise<void>

const sites: Site[] = [
  { tileId: HOME, playerId: 'alice', kind: 'village' },
  { tileId: COLONY, playerId: 'alice', kind: 'colony' },
  { tileId: RIVAL, playerId: 'bob', kind: 'village' },
]

/** Lecture des cases tenues, tirée directement des flux des cases. */
const reader: TerritoryReader = {
  async map() {
    const tiles: OwnedTile[] = []
    for (const tileId of await repo.heldTiles('archive')) {
      const { state } = await repo.load(tileId)
      if (!state.owner) continue
      tiles.push({
        tileId,
        ownerId: state.owner.id,
        ownerName: state.owner.name,
        garrison: headcount(state.garrison),
        unified: state.unified === true,
      })
    }
    return { position: 0, tiles }
  },
}

function setup() {
  const dispatcher = createDispatcher(db, { now: () => Date.now() + 60_000 })
  const service = createTerritoryService(
    repo,
    reader,
    async (tileId) => sites.find((s) => s.tileId === tileId)?.playerId ?? null,
    {
      clock: () => T0,
      marches: createEventStoreMarchRepository(store),
      nobility: createEventStoreNobilityRepository(store),
      sites: async () => sites,
      dispatch: () => dispatcher.dispatch(),
    },
  )
  dispatcher.register(createTerritoryHandlers(service))
  dispatcher.registerFallback(async (message) => void realm.push(message))
  drain = async () => {
    while ((await dispatcher.dispatch()).delivered > 0) {}
  }
  return service
}

/** Fait tenir une case par un joueur, par une expédition. */
const hold = (service: ReturnType<typeof setup>, tileId: string, playerId = 'alice') =>
  service.arrive({
    expeditionId: `${playerId}-${tileId}`,
    playerId,
    playerName: playerId === 'alice' ? 'Valombre' : 'Brumeval',
    tileId,
    units: { soldier: 2 },
  })

beforeEach(async () => {
  db = await createTestDatabase()
  store = createEventStore(db)
  repo = createEventStoreTileRepository(store)
  realm = []
})

describe('Territoire - unification', () => {
  it('exige toutes les cases occupables à portée, hors villages, colonies, eau et montagne', async () => {
    const service = setup()
    const status = await service.unification('alice', HOME)
    const home = hexOf(HOME)
    if (!status || !home) throw new Error('lieu introuvable')
    const expected = hexesWithin(home, 6)
      .filter((hex) => isClaimable(hex) && terrainOf(hex) !== 'mountain')
      .map(tileIdOf)
      .filter((id) => id !== COLONY && id !== RIVAL)
    expect(status).toMatchObject({ kind: 'village', range: 6, unified: false, rank: 0 })
    expect(status.required).toBe(expected.length)
    expect(status.missing.sort()).toEqual(expected.sort())
    // Une colonie a une portée plus courte, et attend le village.
    expect(await service.unification('alice', COLONY)).toMatchObject({
      range: 4,
      villageFirst: true,
    })
    // Le lieu d'un autre joueur n'est pas le sien.
    expect(await service.unification('alice', RIVAL)).toBeNull()
  })

  it('unifie le territoire : les garnisons disparaissent, la case est acquise pour de bon', async () => {
    const service = setup()
    const missing = (await service.unification('alice', HOME))?.missing ?? []
    expect(await service.unify('alice', HOME)).toEqual({
      ok: false,
      error: { code: 'NOT_CONTROLLED', missing: missing.length },
    })
    for (const tileId of missing) await hold(service, tileId)

    expect(await service.unify('alice', COLONY)).toEqual({
      ok: false,
      error: { code: 'VILLAGE_FIRST' },
    })
    expect(await service.unify('alice', HOME)).toEqual({ ok: true, rank: 1 })
    await drain()
    expect(await service.unify('alice', HOME)).toEqual({
      ok: false,
      error: { code: 'ALREADY_UNIFIED' },
    })

    const tile = missing[0] as string
    expect((await repo.load(tile)).state).toMatchObject({ unified: true, garrison: {} })
    // La montagne (et, sur une carte de continents, l'eau) libre du territoire lui revient.
    const home = hexOf(HOME) as { x: number; y: number }
    const free = hexesWithin(home, 6).filter((hex) => {
      const terrain = terrainOf(hex)
      const settled = sites.some((site) => site.tileId === tileIdOf(hex))
      // Sur cette carte ancienne, l'eau ne se tient pas : seule la montagne entre.
      return !settled && isClaimable(hex) && (terrain === 'water' || terrain === 'mountain')
    })
    expect(free.length).toBeGreaterThan(0)
    for (const hex of free) {
      expect((await repo.load(tileIdOf(hex))).state, tileIdOf(hex)).toMatchObject({
        owner: { id: 'alice', name: 'Valombre' },
        unified: true,
      })
    }
    expect(realm.map((m) => m.payload)).toContainEqual(
      expect.objectContaining({ playerId: 'alice', site: HOME, kind: 'village', rank: 1 }),
    )

    // Une case unifiée ne se rappelle pas, et aucune expédition ne la prend.
    expect(await service.recall('alice', tile)).toEqual({
      ok: false,
      error: { code: 'UNIFIED' },
    })
    await hold(service, tile, 'bob')
    expect((await repo.load(tile)).state.owner?.id).toBe('alice')

    // La colonie s'unifie ensuite, une fois tenues ses cases hors de portée du village : rang 2.
    const rest = await service.unification('alice', COLONY)
    expect(rest).toMatchObject({ villageFirst: false, rank: 1 })
    for (const tileId of rest?.missing ?? []) await hold(service, tileId)
    expect(await service.unify('alice', COLONY)).toEqual({ ok: true, rank: 2 })
  })

  it("ne compte pas les terres unifiées d'un autre joueur", async () => {
    const service = setup()
    // Bob unifie autour de son village : ses cases à portée d'Alice ne lui sont plus demandées.
    const bob = (await service.unification('bob', RIVAL))?.missing ?? []
    for (const tileId of bob) await hold(service, tileId, 'bob')
    expect(await service.unify('bob', RIVAL)).toMatchObject({ ok: true })
    await drain()

    const status = await service.unification('alice', HOME)
    const home = hexOf(HOME) as { x: number; y: number }
    const shared = bob.filter((id) => hexDistance(home, hexOf(id) as typeof home) <= 6)
    expect(shared.length).toBeGreaterThan(0)
    for (const id of shared) expect(status?.missing).not.toContain(id)
  })
})
