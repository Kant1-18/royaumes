import { beforeEach, describe, expect, it } from 'vitest'
import { createTestDatabase } from '@/platform/db/client'
import { createEventStore, type EventStore } from '@/platform/event-store/event-store'
import { createEventStoreTileRepository } from '../infrastructure/event-store-tile-repository'
import type { TerritoryReader, TileRepository } from './ports'
import { createTerritoryService } from './territory-service'

let store: EventStore
let repo: TileRepository
const reader: TerritoryReader = { map: async () => ({ position: 0, tiles: [] }) }
const service = () =>
  createTerritoryService(repo, reader, async () => false, { clock: () => Date.UTC(2026, 0, 1) })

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
    expect((await repo.heldTiles()).sort()).toEqual(['5-5', '6-5'])

    await service().reset({ world: 1, seed: 42 })
    expect(await repo.world()).toMatchObject({ world: 1, seed: 42 })
    expect(await repo.heldTiles()).toEqual([])
    expect((await repo.load('5-5')).state).toMatchObject({ owner: null, garrison: {} })

    // Une expédition de l'ancienne carte s'efface ; une de la nouvelle s'établit.
    await service().arrive(arrival('e3', '7-5', 0))
    expect(await repo.heldTiles()).toEqual([])
    await service().arrive(arrival('e4', '7-5', 1))
    expect(await repo.heldTiles()).toEqual(['7-5'])

    // Une carte déjà adoptée ne libère rien de plus.
    await service().reset({ world: 1, seed: 42 })
    expect(await repo.heldTiles()).toEqual(['7-5'])
  })

  it("fait attendre une expédition d'une carte pas encore adoptée", async () => {
    await expect(service().arrive(arrival('e1', '5-5', 2))).rejects.toThrow(/pas encore adoptée/)
  })
})
