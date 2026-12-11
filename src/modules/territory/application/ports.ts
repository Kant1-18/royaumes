import type { NewMessage } from '@/platform/outbox/outbox'
import type { MarchView, OwnedTile } from '../contracts'
import type { MarchEvent, MarchState } from '../domain/march'
import type { NobilityEvent, NobilityState, SiteKind } from '../domain/nobility'
import type { TileEvent, TileState } from '../domain/tile'

/** Port de persistance des cases, défini par la couche application. */
export interface TileRepository {
  /**
   * Charge l'état d'une case, reconstruit à partir de ses événements, et sa version. La case est
   * désignée par sa clé qualifiée par la partie (« partie~x-y », ou « x-y » dans l'archive).
   */
  load(key: string): Promise<{ state: TileState; version: number }>
  /** Enregistre des événements et les messages qu'ils déclenchent, dans une même transaction. */
  save(key: string, version: number, events: TileEvent[], messages: NewMessage[]): Promise<void>

  /** Cases tenues d'une partie, lues dans le journal (identifiants nus « x-y »). */
  heldTiles(game: string): Promise<string[]>

  /** Carte d'une partie : son numéro et sa graine. */
  world(game: string): Promise<{ world: number; seed: number; version: number }>

  /** Adopte une nouvelle carte (archive seulement) ; une ConcurrencyError peut être levée. */
  adoptWorld(version: number, world: { world: number; seed: number }, at: number): Promise<void>
}

/** Lecture des cases tenues, tirée de la projection du Territoire. */
export interface TerritoryReader {
  /** Cases tenues d'une partie, avec leurs identifiants nus. */
  map(game: string): Promise<{ position: number; tiles: OwnedTile[]; marches?: MarchView[] }>
}

/**
 * Joueur dont un village ou une colonie occupe une case (null pour une case libre) : une telle
 * case ne se conquiert pas, et seul son joueur la traverse.
 */
export type VillageLocator = (game: string, tileId: string) => Promise<string | null>

/** Lieu de la carte : le village principal ou une colonie d'un joueur, et sa case. */
export interface Site {
  tileId: string
  playerId: string
  kind: SiteKind
}

/** Tous les villages et colonies de la carte ; fourni par la Carte. */
export type SiteLocator = (game: string) => Promise<Site[]>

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

/** Traités entre seigneurs, tels que le Territoire en a besoin ; fournis par la Diplomatie. */
export interface Pacts {
  /** Vrai si un traité interdit à attacker d'assaillir les cases de holder. */
  forbidsAttack(attacker: string, holder: string): Promise<boolean>
  /** Vrai si holder accorde à walker le passage sur ses cases. */
  grantsPassage(walker: string, holder: string): Promise<boolean>
}

export const NO_PACTS: Pacts = {
  forbidsAttack: async () => false,
  grantsPassage: async () => false,
}
