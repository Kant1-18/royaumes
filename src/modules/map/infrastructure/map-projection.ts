import { sql } from 'drizzle-orm'
import { gameOf, qualify } from '@/modules/games/contracts'
import { VILLAGE_CHANNEL_PREFIX } from '@/modules/realm/contracts'
import type { Projection } from '@/platform/projection/projection'
import { colonies, villages } from './schema'

/*
 * Données des événements du Village lus par la Carte : son langage publié.
 * Seuls les champs utiles sont décrits.
 */
interface VillageFoundedData {
  name: string
  home?: { x: number; y: number }
  /** Blason tiré au sort à la fondation (absent des fondations plus anciennes). */
  style?: { banner: string; emblem: string }
}
interface VillageRelocatedData {
  /** Absente : le village attend que son joueur rejoigne la nouvelle carte. */
  home?: { x: number; y: number }
}
interface VillageJoinedData {
  home: { x: number; y: number }
}
interface ColonyFoundedData {
  tileId: string
  name: string
}
interface SiteUnifiedData {
  site: string
  kind: 'village' | 'colony'
  rank: number
}
interface ColonyLostData {
  site: string
}
interface ColonyConqueredData {
  tileId: string
  name: string
}
interface VillageCustomizedData {
  style: { banner: string; emblem: string }
}

/**
 * Projection de la carte : un village par joueur, avec la somme de ses niveaux, la couleur
 * de sa bannière et son blason ; et les colonies, une par case.
 */
export const mapProjection: Projection = {
  name: 'map',
  version: 4,
  eventTypes: [
    'VillageFounded',
    'BuildingUpgraded',
    'VillageCustomized',
    'ColonyFounded',
    'VillageRelocated',
    'VillageJoined',
    'VillageConquered',
    'SiteUnified',
    'ColonyLost',
    'ColonyConquered',
  ],

  async apply(event, tx) {
    const playerId = event.stream.slice(VILLAGE_CHANNEL_PREFIX.length)
    // Les colonies sont rangées sous la case qualifiée par la partie du joueur.
    const key = (tileId: string) => qualify(gameOf(playerId), tileId)
    switch (event.type) {
      case 'VillageFounded': {
        // Les niveaux de départ (scierie et carrière au niveau 1) comptent pour deux.
        const { name, home, style } = event.data as unknown as VillageFoundedData
        const at = { x: home?.x ?? null, y: home?.y ?? null }
        const look = style ? { banner: style.banner, emblem: style.emblem } : {}
        await tx
          .insert(villages)
          .values({ playerId, name, levels: 2, ...at, ...look })
          .onConflictDoUpdate({ target: villages.playerId, set: { name, ...at, ...look } })
        return
      }
      case 'VillageRelocated': {
        // Nouvelle carte : le village change de case, et ses colonies disparaissent.
        const { home } = event.data as unknown as VillageRelocatedData
        await tx
          .update(villages)
          .set(
            home
              ? { x: home.x, y: home.y, rank: 0, placed: true }
              : { x: null, y: null, rank: 0, placed: false },
          )
          .where(sql`${villages.playerId} = ${playerId}`)
        await tx.delete(colonies).where(sql`${colonies.playerId} = ${playerId}`)
        return
      }
      case 'VillageConquered': {
        // Village conquis : il quitte la carte (sa case devient un bourg du vainqueur), et perd
        // le titre de son territoire unifié.
        const { unified, rank } = event.data as { unified?: boolean; rank?: number }
        await tx
          .update(villages)
          .set({
            x: null,
            y: null,
            placed: false,
            // Règles des ères : le rang restant est donné.
            ...(rank !== undefined
              ? { rank }
              : unified
                ? { rank: sql`greatest(${villages.rank} - 1, 0)` }
                : {}),
          })
          .where(sql`${villages.playerId} = ${playerId}`)
        return
      }
      case 'VillageJoined': {
        // Le joueur rejoint la carte : son village y reçoit sa case.
        const { home } = event.data as unknown as VillageJoinedData
        await tx
          .update(villages)
          .set({ x: home.x, y: home.y, placed: true })
          .where(sql`${villages.playerId} = ${playerId}`)
        return
      }
      case 'VillageCustomized': {
        const { style } = event.data as unknown as VillageCustomizedData
        await tx
          .update(villages)
          .set({ banner: style.banner, emblem: style.emblem })
          .where(sql`${villages.playerId} = ${playerId}`)
        return
      }
      case 'ColonyFounded': {
        const { tileId, name } = event.data as unknown as ColonyFoundedData
        await tx
          .insert(colonies)
          .values({ tileId: key(tileId), playerId, name })
          .onConflictDoNothing()
        return
      }
      case 'SiteUnified': {
        // Territoire unifié : le joueur monte d'un rang, et une colonie devient un bourg.
        const { site, kind, rank } = event.data as unknown as SiteUnifiedData
        await tx
          .update(villages)
          .set({ rank: sql`greatest(${villages.rank}, ${rank})` })
          .where(sql`${villages.playerId} = ${playerId}`)
        if (kind === 'colony') {
          await tx
            .update(colonies)
            .set({ borough: true })
            .where(sql`${colonies.tileId} = ${key(site)} and ${colonies.playerId} = ${playerId}`)
        }
        return
      }
      case 'ColonyLost': {
        // Bourg conquis par un autre joueur : il quitte le perdant, avec un titre.
        const { site, rank } = event.data as unknown as ColonyLostData & { rank?: number }
        await tx
          .delete(colonies)
          .where(sql`${colonies.tileId} = ${key(site)} and ${colonies.playerId} = ${playerId}`)
        await tx
          .update(villages)
          .set({ rank: rank !== undefined ? rank : sql`greatest(${villages.rank} - 1, 0)` })
          .where(sql`${villages.playerId} = ${playerId}`)
        return
      }
      case 'ColonyConquered': {
        const { tileId, name } = event.data as unknown as ColonyConqueredData
        const row = { playerId, name, borough: true }
        await tx
          .insert(colonies)
          .values({ tileId: key(tileId), ...row })
          .onConflictDoUpdate({ target: colonies.tileId, set: row })
        return
      }
      case 'BuildingUpgraded':
        // Chaque amélioration ajoute un niveau à l'un des bâtiments.
        await tx
          .update(villages)
          .set({ levels: sql`${villages.levels} + 1` })
          .where(sql`${villages.playerId} = ${playerId}`)
        return
    }
  },

  async reset(tx) {
    await tx.delete(villages)
    await tx.delete(colonies)
  },
}
