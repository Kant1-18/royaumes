import type { NewMessage } from '@/platform/outbox/outbox'
import type { OwnedTile } from '../contracts'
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

/** Indique si un village occupe une case : il ne peut pas être conquis comme une case. */
export type VillageLocator = (tileId: string) => Promise<boolean>
