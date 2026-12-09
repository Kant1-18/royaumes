import { beforeEach, describe, expect, it } from 'vitest'
import { createTestDatabase } from '@/platform/db/client'
import {
  createEventStore,
  type EventStore,
  type NewEvent,
} from '@/platform/event-store/event-store'
import { createProjectionRunner } from '@/platform/projection/projection'
import type { RankingReader } from '../application/ranking-reader'
import { createDrizzleRankingReader } from './drizzle-ranking-reader'

// Chaque test dispose d'un journal neuf et d'un classement vide.
let store: EventStore
let reader: RankingReader
beforeEach(async () => {
  const db = await createTestDatabase()
  store = createEventStore(db)
  reader = createDrizzleRankingReader(db, createProjectionRunner(db))
})

// Événements du Village, réduits aux champs lus par le classement.
const founded = (name: string): NewEvent => ({ type: 'VillageFounded', data: { name } })
const upgraded: NewEvent = { type: 'BuildingUpgraded', data: { building: 'farm', toLevel: 1 } }
const unified = (rank: number): NewEvent => ({ type: 'SiteUnified', data: { rank } })
const raid = (outcome: 'victory' | 'defeat'): NewEvent => ({
  type: 'RaidReturned',
  data: { outcome },
})

const tile = (tileId: string, held: boolean): NewEvent => ({
  type: 'TileUpdated',
  data: { tileId, held, seq: 1, yield: {} },
})

describe('Projection du classement', () => {
  it('classe les villages par score : titre, colonies, raids, terres et bâtiments', async () => {
    await store.append('village-alice', 0, [founded('Valombre'), upgraded, upgraded, unified(1)])
    await store.append('village-bob', 0, [
      founded('Brumeval'),
      upgraded,
      upgraded,
      upgraded,
      raid('victory'),
      raid('defeat'),
    ])
    await store.append('village-carol', 0, [founded('Pré-Haut'), upgraded, upgraded, upgraded])

    const { entries } = await reader.top(20)
    expect(entries.map((e) => [e.label, e.score, e.nobility, e.upgrades, e.raidsWon])).toEqual([
      ['Valombre', 1010, 1, 2, 0],
      ['Brumeval', 75, 0, 3, 1],
      ['Pré-Haut', 15, 0, 3, 0],
    ])
    expect(entries.map((e) => e.rank)).toEqual([1, 2, 3])
  })

  it('perd un titre avec un bourg conquis, et tous avec une nouvelle carte', async () => {
    await store.append('village-alice', 0, [
      founded('Valombre'),
      unified(1),
      unified(2),
      { type: 'ColonyLost', data: { site: '3-3' } },
    ])
    expect((await reader.top(20)).entries[0]).toMatchObject({ nobility: 1 })
    await store.append('village-alice', 4, [{ type: 'VillageRelocated', data: {} }])
    expect((await reader.top(20)).entries[0]).toMatchObject({ nobility: 0 })
  })
})

describe('Classement de la carte', () => {
  it('compte terres et colonies une fois, et repart de zéro avec une nouvelle carte', async () => {
    await store.append('village-alice', 0, [
      founded('Valombre'),
      upgraded,
      tile('1-1', true),
      tile('1-1', true),
      tile('2-2', true),
      tile('2-2', false),
      tile('3-3', true),
      { type: 'ColonyFounded', data: { tileId: '1-1', name: 'Bourg' } },
      raid('victory'),
    ])
    expect((await reader.top(20)).entries[0]).toMatchObject({
      tiles: 2,
      colonies: 1,
      raidsWon: 1,
      upgrades: 1,
      score: 300 + 60 + 2 * 40 + 5,
    })
    await store.append('village-alice', 9, [{ type: 'VillageRelocated', data: {} }])
    expect((await reader.top(20)).entries[0]).toMatchObject({
      score: 0,
      tiles: 0,
      colonies: 0,
      raidsWon: 0,
      upgrades: 0,
    })
  })
})
