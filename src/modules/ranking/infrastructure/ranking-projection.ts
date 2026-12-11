import { and, eq, sql } from 'drizzle-orm'
import { VILLAGE_CHANNEL_PREFIX } from '@/modules/realm/contracts'
import type { StoredEvent } from '@/platform/event-store/event-store'
import type { DbTransaction, Projection } from '@/platform/projection/projection'
import { holdings, players } from './schema'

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
interface TileUpdatedData {
  tileId: string
  held: boolean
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

/** Le joueur perd toutes ses terres : nouvelle carte, ou village conquis avant la règle partielle. */
async function dropLands(tx: DbTransaction, playerId: string) {
  await tx.delete(holdings).where(eq(holdings.playerId, playerId))
  await upsert(tx, playerId, {}, { tiles: 0 })
}

/**
 * Projection du classement : met à jour les totaux des seigneurs à partir du journal.
 * Version 4 : le classement est celui de la carte courante (titre, terres, colonies, raids et
 * bâtiments améliorés depuis son tirage) ; une nouvelle carte le remet à zéro.
 */
export const rankingProjection: Projection = {
  name: 'ranking',
  version: 4,
  eventTypes: [
    'VillageFounded',
    'BuildingUpgraded',
    'SiteUnified',
    'ColonyFounded',
    'ColonyConquered',
    'ColonyLost',
    'TileUpdated',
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
      case 'ColonyFounded':
      case 'ColonyConquered':
        await upsert(tx, playerId, { colonies: 1 }, { colonies: sql`${players.colonies} + 1` })
        return
      case 'ColonyLost': {
        // Règles des ères : le rang restant est donné ; sinon, un rang de moins.
        const { rank } = event.data as { rank?: number }
        await upsert(
          tx,
          playerId,
          {},
          {
            nobility: rank !== undefined ? rank : sql`greatest(${players.nobility} - 1, 0)`,
            colonies: sql`greatest(${players.colonies} - 1, 0)`,
          },
        )
        return
      }
      case 'TileUpdated': {
        // Une terre gagnée compte une fois, une terre perdue cesse de compter.
        const { tileId, held } = event.data as unknown as TileUpdatedData
        const changed = held
          ? await tx
              .insert(holdings)
              .values({ playerId, tileId })
              .onConflictDoNothing()
              .returning({ tileId: holdings.tileId })
          : await tx
              .delete(holdings)
              .where(and(eq(holdings.playerId, playerId), eq(holdings.tileId, tileId)))
              .returning({ tileId: holdings.tileId })
        if (changed.length === 0) return
        const step = held ? 1 : -1
        await upsert(
          tx,
          playerId,
          { tiles: Math.max(0, step) },
          { tiles: sql`greatest(${players.tiles} + ${step}, 0)` },
        )
        return
      }
      // Village conquis : ses terres passent au vainqueur, et le titre de son territoire.
      case 'VillageConquered': {
        // Conquête partielle : les terres perdues sont retirées une à une, à leur transfert.
        if (!(event.data as { partial?: boolean }).partial) await dropLands(tx, playerId)
        const { unified, rank } = event.data as { unified?: boolean; rank?: number }
        if (rank !== undefined) {
          await upsert(tx, playerId, {}, { nobility: rank })
          return
        }
        if (!unified) return
        await upsert(tx, playerId, {}, { nobility: sql`greatest(${players.nobility} - 1, 0)` })
        return
      }
      // Nouvelle carte : le classement de la précédente est effacé.
      case 'VillageRelocated':
        await dropLands(tx, playerId)
        await upsert(tx, playerId, {}, { nobility: 0, colonies: 0, upgrades: 0, raidsWon: 0 })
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
    await tx.delete(holdings)
    await tx.delete(players)
  },
}
