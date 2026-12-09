import type { NewMessage } from '@/platform/outbox/outbox'
import type { OwnedTile } from '../contracts'
import type { MarchEvent, MarchState } from '../domain/march'
import type { NobilityEvent, NobilityState, SiteKind } from '../domain/nobility'
import type { TileEvent, TileState } from '../domain/tile'

/** Port de persistance des cases, défini par la couche application. */
export interface TileRepository {
  /** Charge l'état d'une case, reconstruit à partir de ses événements, et sa version. */
  load(tileId: string): Promise<{ state: TileState; version: number }>
  /** Enregistre des événements et les messages qu'ils déclenchent, dans une même transaction. */
  save(tileId: string, version: number, events: TileEvent[], messages: NewMessage[]): Promise<void>

  /** Cases tenues, lues dans le journal : la liste est à jour, sans attendre la projection. */
  heldTiles(): Promise<string[]>

  /** Carte courante, telle que le Village l'a annoncée : 0 et 0 pour la carte d'origine. */
  world(): Promise<{ world: number; seed: number; version: number }>

  /** Adopte une nouvelle carte ; une ConcurrencyError est levée si une autre l'a précédée. */
  adoptWorld(version: number, world: { world: number; seed: number }, at: number): Promise<void>
}

/** Lecture des cases tenues, tirée de la projection du Territoire. */
export interface TerritoryReader {
  map(): Promise<{ position: number; tiles: OwnedTile[] }>
}

/**
 * Joueur dont un village ou une colonie occupe une case (null pour une case libre) : une telle
 * case ne se conquiert pas, et seul son joueur la traverse.
 */
export type VillageLocator = (tileId: string) => Promise<string | null>

/** Lieu de la carte : le village principal ou une colonie d'un joueur, et sa case. */
export interface Site {
  tileId: string
  playerId: string
  kind: SiteKind
}

/** Tous les villages et colonies de la carte ; fourni par la Carte. */
export type SiteLocator = () => Promise<Site[]>

/** Port de persistance de la noblesse : un flux par joueur. */
export interface NobilityRepository {
  load(playerId: string): Promise<{ state: NobilityState; version: number }>
  save(
    playerId: string,
    version: number,
    events: NobilityEvent[],
    messages: NewMessage[],
  ): Promise<void>
}

/** Port de persistance des marches : un flux par expédition. */
export interface MarchRepository {
  load(expeditionId: string): Promise<{ state: MarchState; version: number }>
  save(
    expeditionId: string,
    version: number,
    events: MarchEvent[],
    messages: NewMessage[],
  ): Promise<void>
}
