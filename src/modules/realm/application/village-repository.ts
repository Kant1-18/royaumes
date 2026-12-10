import type { NewMessage } from '@/platform/outbox/outbox'
import type { VillageEvent, VillageState } from '../domain/village'
import type { Hex, MapSeed } from '../domain/world'

/**
 * Port de persistance du Village, défini par la couche application.
 * Il est exprimé dans les termes du domaine (états, événements) et ignore
 * tout du stockage concret, fourni par un adaptateur de l'infrastructure.
 */
export interface VillageRepository {
  /**
   * Charge l'état du village d'un joueur, reconstruit à partir de ses événements,
   * ainsi que sa version : le nombre d'événements déjà enregistrés.
   */
  load(userId: string): Promise<{ state: VillageState; version: number }>

  /**
   * Enregistre de nouveaux événements à la suite des précédents.
   * expectedVersion est la version lue au chargement : si d'autres événements
   * ont été enregistrés entre-temps, l'enregistrement est refusé par une
   * ConcurrencyError, l'erreur du journal d'événements de la plateforme.
   * Les messages éventuels sont enregistrés dans la boîte d'envoi, avec les événements.
   */
  save(
    userId: string,
    expectedVersion: number,
    events: VillageEvent[],
    messages?: NewMessage[],
  ): Promise<void>

  /**
   * Oublie les états gardés en mémoire : après une réécriture du journal (effacement d'un
   * joueur), les prochains chargements relisent les flux en entier.
   */
  forget?(): void

  /** Cases des villages et colonies d'une partie, pour placer les suivants à l'écart. */
  homes(game: string): Promise<Hex[]>

  /** Joueurs qui ont fondé un village, dans l'ordre des fondations. */
  players(): Promise<string[]>

  /** Carte courante : son numéro, sa graine (0 et 0 pour la carte d'origine), et la version. */
  world(): Promise<World & { version: number }>

  /** Joueurs qui votent pour une nouvelle carte, depuis le dernier tirage, et la version. */
  votes(): Promise<{ voters: string[]; version: number }>

  /**
   * Enregistre un vote (cast) ou son retrait ; une ConcurrencyError est levée si le flux des
   * cartes a changé entre-temps.
   */
  saveVote(expectedVersion: number, playerId: string, cast: boolean, at: number): Promise<void>

  /**
   * Enregistre une nouvelle carte, avec les messages qui l'annoncent aux autres modules.
   * Une ConcurrencyError est levée si une autre carte a été tirée entre-temps.
   */
  saveWorld(
    expectedVersion: number,
    world: World,
    at: number,
    messages: NewMessage[],
  ): Promise<void>
}

/** Carte du royaume : son numéro et la graine de son terrain. */
export interface World {
  world: number
  seed: MapSeed
}
