import { and, eq } from 'drizzle-orm'
import { FORGE_STREAM_PREFIX } from '@/modules/forge/contracts'
import { OFFER_STREAM_PREFIX } from '@/modules/market/contracts'
import { VILLAGE_CHANNEL_PREFIX } from '@/modules/realm/contracts'
import type { StoredEvent } from '@/platform/event-store/event-store'
import type { DbTransaction, Projection } from '@/platform/projection/projection'
import { METRIC_MODE, type Metric, unlockedBy } from '../domain/catalog'
import { pendingTrades, progress, unlocked } from './schema'

/*
 * Données des événements lus par les Succès : le langage publié du Village, du Donjon, de la
 * Forge et du Marché. Seuls les champs utiles sont décrits.
 */
interface BuildingUpgradedData {
  toLevel: number
}
interface UnitsTrainingStartedData {
  count: number
}
interface RaidReturnedData {
  outcome: 'victory' | 'defeat'
}
interface RaidDefendedData {
  victory: boolean
}
interface GameEndedData {
  result: 'won' | 'lost'
  heroIds: string[]
}
interface OfferPublishedData {
  sellerId: string
}
interface OfferAcceptedData {
  buyerId: string
}

/** Identifiant tiré du nom d'un flux : « village-7f3a » donne « 7f3a ». */
const idFrom = (event: StoredEvent, prefix: string) => event.stream.slice(prefix.length)

/** Les compagnons du Donjon sont identifiés par ce préfixe : ce ne sont pas des joueurs. */
const COMPANION_PREFIX = 'companion-'

/**
 * Fait évoluer un compteur d'un joueur, puis enregistre les succès que ce changement débloque,
 * datés de l'événement qui les débloque.
 */
async function bump(
  tx: DbTransaction,
  playerId: string,
  metric: Metric,
  value: number,
  at: number,
) {
  const key = and(eq(progress.playerId, playerId), eq(progress.metric, metric))
  const [row] = await tx.select().from(progress).where(key)
  const before = row?.value ?? 0
  const after = METRIC_MODE[metric] === 'max' ? Math.max(before, value) : before + value
  if (after === before) return
  await tx
    .insert(progress)
    .values({ playerId, metric, value: after })
    .onConflictDoUpdate({ target: [progress.playerId, progress.metric], set: { value: after } })
  const fresh = unlockedBy(metric, before, after)
  if (fresh.length > 0) {
    await tx
      .insert(unlocked)
      .values(
        fresh.map((achievement) => ({ playerId, achievementId: achievement.id, unlockedAt: at })),
      )
      .onConflictDoNothing()
  }
}

/** Projection des succès : compteurs des joueurs et succès débloqués, à partir du journal. */
export const achievementsProjection: Projection = {
  name: 'achievements',
  version: 3,
  eventTypes: [
    'VillageFounded',
    'BuildingUpgraded',
    'UnitsTrainingStarted',
    'RaidReturned',
    'RaidDefended',
    'GameEnded',
    'ForgingStarted',
    'OfferPublished',
    'OfferAccepted',
    'TradeCompleted',
    'OfferWithdrawn',
    'TileOccupied',
    'TileConquered',
    'ColonyFounded',
  ],

  async apply(event, tx) {
    const at = new Date(event.occurredAt).getTime()
    const village = () => idFrom(event, VILLAGE_CHANNEL_PREFIX)
    const offerId = () => idFrom(event, OFFER_STREAM_PREFIX)

    switch (event.type) {
      case 'VillageFounded':
        return bump(tx, village(), 'villages', 1, at)

      case 'BuildingUpgraded': {
        const { toLevel } = event.data as unknown as BuildingUpgradedData
        await bump(tx, village(), 'upgrades', 1, at)
        return bump(tx, village(), 'maxLevel', toLevel, at)
      }

      case 'UnitsTrainingStarted': {
        const { count } = event.data as unknown as UnitsTrainingStartedData
        return bump(tx, village(), 'unitsTrained', count, at)
      }

      case 'RaidReturned': {
        const { outcome } = event.data as unknown as RaidReturnedData
        if (outcome === 'victory') await bump(tx, village(), 'raidsWon', 1, at)
        return
      }

      case 'RaidDefended': {
        // L'événement est enregistré dans le flux du défenseur ; victory désigne l'attaquant.
        const { victory } = event.data as unknown as RaidDefendedData
        if (!victory) await bump(tx, village(), 'raidsRepelled', 1, at)
        return
      }

      case 'GameEnded': {
        const { result, heroIds } = event.data as unknown as GameEndedData
        if (result !== 'won') return
        for (const id of heroIds.filter((id) => !id.startsWith(COMPANION_PREFIX))) {
          await bump(tx, id, 'expeditionsWon', 1, at)
        }
        return
      }

      case 'ForgingStarted':
        return bump(tx, idFrom(event, FORGE_STREAM_PREFIX), 'itemsForged', 1, at)

      // L'événement qui conclut un échange ne nomme ni le vendeur ni l'acheteur : ils sont
      // retenus depuis la publication et l'acceptation de l'offre.
      case 'OfferPublished': {
        const { sellerId } = event.data as unknown as OfferPublishedData
        await tx
          .insert(pendingTrades)
          .values({ offerId: offerId(), sellerId })
          .onConflictDoNothing()
        return
      }

      case 'OfferAccepted': {
        const { buyerId } = event.data as unknown as OfferAcceptedData
        await tx.update(pendingTrades).set({ buyerId }).where(eq(pendingTrades.offerId, offerId()))
        return
      }

      case 'TradeCompleted': {
        const [trade] = await tx
          .select()
          .from(pendingTrades)
          .where(eq(pendingTrades.offerId, offerId()))
        if (trade) {
          await bump(tx, trade.sellerId, 'tradesCompleted', 1, at)
          if (trade.buyerId) await bump(tx, trade.buyerId, 'tradesCompleted', 1, at)
        }
        await tx.delete(pendingTrades).where(eq(pendingTrades.offerId, offerId()))
        return
      }

      // Territoire : les événements des cases nomment le joueur qui s'y établit.
      case 'ColonyFounded':
        await bump(tx, village(), 'coloniesFounded', 1, at)
        return
      case 'TileOccupied': {
        const { playerId, claimed } = event.data as { playerId: string; claimed: boolean }
        if (claimed) await bump(tx, playerId, 'tilesClaimed', 1, at)
        return
      }
      case 'TileConquered': {
        const { playerId } = event.data as { playerId: string }
        await bump(tx, playerId, 'tilesClaimed', 1, at)
        return bump(tx, playerId, 'tilesConquered', 1, at)
      }

      case 'OfferWithdrawn':
        await tx.delete(pendingTrades).where(eq(pendingTrades.offerId, offerId()))
        return
    }
  },

  async reset(tx) {
    await tx.delete(pendingTrades)
    await tx.delete(unlocked)
    await tx.delete(progress)
  },
}
