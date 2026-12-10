import { beforeEach, describe, expect, it } from 'vitest'
import { createTestDatabase } from '@/platform/db/client'
import { createEventStore, type EventStore } from '@/platform/event-store/event-store'
import {
  createEventStoreMarchRepository,
  createEventStoreTileRepository,
} from '../infrastructure/event-store-tile-repository'
import type { TerritoryReader, TileRepository } from './ports'
import { createTerritoryService } from './territory-service'

let store: EventStore
let repo: TileRepository
const reader: TerritoryReader = { map: async () => ({ position: 0, tiles: [] }) }
const service = () =>
  createTerritoryService(repo, reader, async () => null, { clock: () => Date.UTC(2026, 0, 1) })

const arrival = (expeditionId: string, tileId: string, world?: number) => ({
  expeditionId,
  playerId: 'alice',
  playerName: 'Valombre',
  tileId,
  units: { soldier: 3 },
  ...(world === undefined ? {} : { world }),
})

beforeEach(async () => {
  store = createEventStore(await createTestDatabase())
  repo = createEventStoreTileRepository(store)
})

describe('Service du Territoire - nouvelle carte', () => {
  it('libère les cases tenues et ignore les expéditions parties sur l’ancienne carte', async () => {
    await service().arrive(arrival('e1', '5-5'))
    await service().arrive(arrival('e2', '6-5'))
    expect((await repo.heldTiles('archive')).sort()).toEqual(['5-5', '6-5'])

    await service().reset({ world: 1, seed: 42 })
    expect(await repo.world('archive')).toMatchObject({ world: 1, seed: 42 })
    expect(await repo.heldTiles('archive')).toEqual([])
    expect((await repo.load('5-5')).state).toMatchObject({ owner: null, garrison: {} })

    // Une expédition de l'ancienne carte s'efface ; une de la nouvelle s'établit.
    await service().arrive(arrival('e3', '7-5', 0))
    expect(await repo.heldTiles('archive')).toEqual([])
    await service().arrive(arrival('e4', '7-5', 1))
    expect(await repo.heldTiles('archive')).toEqual(['7-5'])

    // Une carte déjà adoptée ne libère rien de plus.
    await service().reset({ world: 1, seed: 42 })
    expect(await repo.heldTiles('archive')).toEqual(['7-5'])
  })

  it("fait attendre une expédition d'une carte pas encore adoptée", async () => {
    await expect(service().arrive(arrival('e1', '5-5', 2))).rejects.toThrow(/pas encore adoptée/)
  })
})

describe('Service du Territoire - marche', () => {
  const march = (path: string[]) => ({
    expeditionId: 'm1',
    playerId: 'alice',
    playerName: 'Valombre',
    tileId: path.at(-1) as string,
    units: { soldier: 3 },
    world: 0,
    returnTo: '5-5',
    path,
    stepMs: 10_000,
    startedAt: Date.UTC(2026, 0, 1),
  })
  const marches = () => createEventStoreMarchRepository(store)
  const marching = () =>
    createTerritoryService(repo, reader, async () => null, {
      clock: () => Date.UTC(2026, 0, 1) + 15_000,
      marches: marches(),
    })

  it('traverse les cases libres, puis occupe la case visée', async () => {
    await marching().startMarch(march(['6-5', '7-5', '8-5']))
    await marching().step({ expeditionId: 'm1', index: 0 })
    await marching().step({ expeditionId: 'm1', index: 1 })
    expect(await repo.heldTiles('archive')).toEqual([])
    await marching().step({ expeditionId: 'm1', index: 2 })
    expect(await repo.heldTiles('archive')).toEqual(['8-5'])
    expect((await marches().load('m1')).state.status).toBe('ended')
  })

  it("s'arrête sur une case adverse rencontrée en chemin, et l'assaille", async () => {
    await service().arrive({ ...arrival('g1', '7-5'), playerId: 'bob', playerName: 'Rochebrune' })
    await marching().startMarch(march(['6-5', '7-5', '8-5']))
    await marching().step({ expeditionId: 'm1', index: 0 })
    await marching().step({ expeditionId: 'm1', index: 1 })
    // La marche est close sur la case de Bob : la case visée n'est jamais atteinte.
    expect((await marches().load('m1')).state).toMatchObject({ status: 'ended', index: 1 })
    expect((await repo.load('8-5')).state.owner).toBeNull()
  })

  it('rappelle une armée en marche : elle fait demi-tour, et ses pas suivants s’effacent', async () => {
    await marching().startMarch(march(['6-5', '7-5', '8-5']))
    await marching().step({ expeditionId: 'm1', index: 0 })
    expect(await marching().recallMarch('bob', 'm1')).toMatchObject({ ok: false })
    const recalled = await marching().recallMarch('alice', 'm1')
    expect(recalled).toEqual({ ok: true, returnsAt: Date.UTC(2026, 0, 1) + 30_000 })
    await marching().step({ expeditionId: 'm1', index: 1 })
    expect((await marches().load('m1')).state).toMatchObject({ status: 'recalled', index: 0 })
    expect(await marching().recallMarch('alice', 'm1')).toEqual({
      ok: false,
      error: { code: 'NOT_MARCHING' },
    })
  })
})

describe('Service du Territoire - cœur protégé', () => {
  const guarded = () =>
    createTerritoryService(repo, reader, async () => null, {
      clock: () => Date.UTC(2026, 0, 1),
      sites: async () => [{ tileId: '20-20', playerId: 'g1~bob', kind: 'village' }],
    })

  it("n'établit aucune expédition à 3 cases d'une capitale adverse", async () => {
    const seat = (id: string, tileId: string) => ({
      ...arrival(id, tileId, 1),
      playerId: 'g1~alice',
    })
    await guarded().arrive(seat('c1', '22-20'))
    expect(await repo.heldTiles('g1')).toEqual([])
    await guarded().arrive(seat('c2', '25-20'))
    expect(await repo.heldTiles('g1')).toEqual(['25-20'])
  })
})
