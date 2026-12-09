import { sql } from 'drizzle-orm'
import { VILLAGE_CHANNEL_PREFIX } from '@/modules/realm/contracts'
import type { StoredEvent } from '@/platform/event-store/event-store'
import type { DbTransaction, Projection } from '@/platform/projection/projection'
import { players } from './schema'

/*
 * Données des événements du Village lus par le Classement : son « langage publié ».
 * Seuls les champs utiles sont décrits.
 */
interface VillageFoundedData {
  name: string
}
interface SiteUnifiedData {
  rank: number
}
interface RaidReturnedData {
  outcome: 'victory' | 'defeat'
}

/** Identifiant du joueur tiré du nom du flux de son village. */
const playerOf = (event: StoredEvent) => event.stream.slice(VILLAGE_CHANNEL_PREFIX.length)

/** Applique une mise à jour à la ligne d'un joueur, créée au besoin. */
async function upsert(
  tx: DbTransaction,
  playerId: string,
  values: Partial<typeof players.$inferInsert>,
  set: Record<string, unknown>,
) {
  await tx
    .insert(players)
    .values({ playerId, ...values })
    .onConflictDoUpdate({ target: players.playerId, set })
}

/**
 * Projection du classement : met à jour les totaux des seigneurs à partir du journal.
 * Version 3 : le classement ne compte plus que les villages (noblesse, bâtiments, raids).
 */
export const rankingProjection: Projection = {
  name: 'ranking',
  version: 3,
  eventTypes: [
    'VillageFounded',
    'BuildingUpgraded',
    'SiteUnified',
    'ColonyLost',
    'VillageConquered',
    'VillageRelocated',
    'RaidReturned',
  ],

  async apply(event, tx) {
    if (!event.stream.startsWith(VILLAGE_CHANNEL_PREFIX)) return
    const playerId = playerOf(event)
    switch (event.type) {
      case 'VillageFounded': {
        const { name } = event.data as unknown as VillageFoundedData
        await upsert(tx, playerId, { village: name }, { village: name })
        return
      }
      case 'BuildingUpgraded':
        await upsert(tx, playerId, { upgrades: 1 }, { upgrades: sql`${players.upgrades} + 1` })
        return
      case 'SiteUnified': {
        const { rank } = event.data as unknown as SiteUnifiedData
        await upsert(
          tx,
          playerId,
          { nobility: rank },
          { nobility: sql`greatest(${players.nobility}, ${rank})` },
        )
        return
      }
      case 'ColonyLost':
        await upsert(tx, playerId, {}, { nobility: sql`greatest(${players.nobility} - 1, 0)` })
        return
      // Village conquis : le titre de son territoire unifié se perd avec lui.
      case 'VillageConquered':
        if (!(event.data as { unified?: boolean }).unified) return
        await upsert(tx, playerId, {}, { nobility: sql`greatest(${players.nobility} - 1, 0)` })
        return
      // Nouvelle carte : les titres de la précédente sont effacés.
      case 'VillageRelocated':
        await upsert(tx, playerId, {}, { nobility: 0 })
        return
      case 'RaidReturned': {
        const { outcome } = event.data as unknown as RaidReturnedData
        if (outcome !== 'victory') return
        await upsert(tx, playerId, { raidsWon: 1 }, { raidsWon: sql`${players.raidsWon} + 1` })
        return
      }
    }
  },

  async reset(tx) {
    await tx.delete(players)
  },
}
