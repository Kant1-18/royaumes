/**
 * Marche d'une expédition, en TypeScript pur : l'armée avance case par case le long du chemin
 * tracé par son joueur. Chaque pas est décidé ici ; ce qui se passe sur une case (occupation,
 * assaut) appartient à la case elle-même (tile.ts).
 */
import type { Units } from './tile'

/** Expédition en marche : son armée, son chemin et le rythme de ses pas. */
export interface March {
  expeditionId: string
  playerId: string
  playerName: string
  units: Units
  /** Cases du chemin, la case visée en dernier. */
  path: string[]
  stepMs: number
  startedAt: number
  /** Carte sur laquelle la marche a commencé. */
  world: number
  /** Case où l'armée rentre : le village ou la colonie d'où elle est partie. */
  returnTo?: string
  /** Facteur d'attaque de l'armée. */
  might?: number
  /** Raid : le village visé, au bout du chemin, où la bataille est livrée. */
  raid?: { defenderId: string; site?: string; conquest?: boolean }
  /** Renfort de la garnison d'un bourg du joueur, au bout du chemin. */
  garrison?: boolean
  /** Colon qui va fonder une colonie au bout du chemin, et le coût payé pour elle. */
  settle?: { colonyId: string; name: string; cost: Record<string, number | undefined> }
}

export interface MarchState {
  march: March | null
  /** Indice de la dernière case atteinte ; -1 tant que l'armée n'a pas quitté son lieu. */
  index: number
  status: 'none' | 'marching' | 'halted' | 'recalled' | 'ended'
}

export const initialMarch: MarchState = { march: null, index: -1, status: 'none' }

export type MarchEvent =
  | { type: 'MarchStarted'; data: March & { at: number } }
  | { type: 'MarchAdvanced'; data: { index: number; at: number } }
  /** L'armée s'arrête sur une case pour y combattre ou s'y établir : on ne la rappelle plus. */
  | { type: 'MarchHalted'; data: { index: number; at: number } }
  /** Raid vainqueur d'un combat en chemin : ses survivants poursuivent la marche. */
  | { type: 'MarchFought'; data: { index: number; units: Units; at: number } }
  | { type: 'MarchRecalled'; data: { index: number; at: number; returnsAt: number } }
  | { type: 'MarchEnded'; data: { index: number; at: number } }

export function evolveMarch(state: MarchState, event: MarchEvent): MarchState {
  switch (event.type) {
    case 'MarchStarted': {
      const { at: _at, ...march } = event.data
      return { march, index: -1, status: 'marching' }
    }
    case 'MarchAdvanced':
      return { ...state, index: event.data.index }
    case 'MarchHalted':
      return { ...state, index: event.data.index, status: 'halted' }
    case 'MarchFought':
      return state.march
        ? {
            ...state,
            index: event.data.index,
            status: 'marching',
            march: { ...state.march, units: event.data.units },
          }
        : state
    case 'MarchRecalled':
      return { ...state, index: event.data.index, status: 'recalled' }
    case 'MarchEnded':
      return { ...state, index: event.data.index, status: 'ended' }
  }
}

export const replayMarch = (events: MarchEvent[]) => events.reduce(evolveMarch, initialMarch)

/**
 * Ce que l'armée trouve en atteignant une case de son chemin :
 * - une case libre, ou à elle, ou un lieu à elle, qu'elle traverse ;
 * - une case tenue par un autre joueur, qu'elle assaille, ce qui arrête sa marche (un raid
 *   vainqueur la libère et poursuit sa route) ;
 * - un village ou une colonie d'un autre joueur, qui l'arrête : elle fait demi-tour ;
 * - au bout du chemin, la case visée, qu'elle occupe, renforce ou assaille.
 */
export type StepOutcome = 'pass' | 'engage' | 'arrive'

export function stepOutcome(
  march: March,
  index: number,
  tileOwnerId: string | null,
  villageOwnerId: string | null,
): StepOutcome {
  if (index >= march.path.length - 1) return 'arrive'
  if (villageOwnerId !== null && villageOwnerId !== march.playerId) return 'engage'
  if (tileOwnerId !== null && tileOwnerId !== march.playerId) return 'engage'
  return 'pass'
}

/**
 * Durée du retour d'une armée rappelée : le temps déjà passé en marche, qu'elle refait en sens
 * inverse (au moins une seconde, au plus la marche entière).
 */
export function returnDelay(march: March, now: number) {
  const total = march.stepMs * march.path.length
  return Math.min(total, Math.max(1_000, now - march.startedAt))
}

/**
 * Délai avant le pas de rang donné : son échéance est le départ plus autant de pas que son
 * rang, quel que soit l'instant où le pas précédent a été traité. Une marche en retard
 * rattrape ainsi tous ses pas échus d'un coup.
 */
export function stepDelay(march: March, index: number, now: number) {
  return Math.max(0, march.startedAt + (index + 1) * march.stepMs - now)
}
