/**
 * Contrats publics du module Diplomatie : les traités entre seigneurs d'une même partie.
 * Importable par l'interface comme par les autres modules.
 */
import { z } from 'zod'
import type { Lifestyle } from '@/modules/realm/contracts'

export const TREATY_KINDS = [
  'non_aggression',
  'passage',
  'commerce',
  'defense',
  'alliance',
  'vassalage',
] as const
export type TreatyKind = (typeof TREATY_KINDS)[number]

/** Présentation de chaque traité, et de ce qu'il engage. */
export const TREATY_TEXTS: Record<TreatyKind, { name: string; rule: string }> = {
  non_aggression: {
    name: 'Non-agression',
    rule: 'Aucun raid ni assaut entre les deux seigneurs.',
  },
  passage: {
    name: 'Droit de passage',
    rule: 'Les armées traversent sans combat les terres de l’autre.',
  },
  commerce: {
    name: 'Commerce',
    rule: '+5 % de production pour chacun des deux seigneurs.',
  },
  defense: {
    name: 'Alliance défensive',
    rule: 'Non-agression, et +15 % de défense au village de chacun par allié.',
  },
  alliance: {
    name: 'Alliance complète',
    rule: 'Non-agression, passage, défense mutuelle, et victoire partagée.',
  },
  vassalage: {
    name: 'Vassalité',
    rule:
      'Le destinataire devient vassal du proposant : non-agression, passage, et un tribut ' +
      'de 10 % de ses ressources, perçu une fois par jour.',
  },
}

/** Traités qui interdisent toute attaque entre les deux seigneurs. */
export const PEACE_TREATIES: readonly TreatyKind[] = [
  'non_aggression',
  'defense',
  'alliance',
  'vassalage',
]
/** Traités qui ouvrent le passage sur les terres de l'autre. */
export const PASSAGE_TREATIES: readonly TreatyKind[] = ['passage', 'alliance', 'vassalage']
/** Traités qui majorent la défense du village de chacun. */
export const DEFENSE_TREATIES: readonly TreatyKind[] = ['defense', 'alliance']

/** Traités qu'un seigneur peut tenir à la fois (en vigueur ou proposés), hors mode de vie. */
export const BASE_TREATIES = 3
/** Durée minimale d'un traité : rompu avant, il fait du seigneur un parjure. */
export const TREATY_MIN_MS = 72 * 3_600_000
/** Durée du parjure, hors mode de vie. */
export const PERJURY_MS = 72 * 3_600_000
/** Tribut du vassal : sa part de chaque ressource, et son rythme. */
export const TRIBUTE_SHARE = 0.1
export const TRIBUTE_EVERY_MS = 24 * 3_600_000

export const ProposeTreatyInput = z.object({
  to: z.string().min(1).max(200),
  kind: z.enum(TREATY_KINDS),
})
export type ProposeTreatyInput = z.infer<typeof ProposeTreatyInput>

export type TreatyStatus = 'proposed' | 'active' | 'refused' | 'cancelled' | 'broken'

/** Traité vu par l'un de ses deux seigneurs. */
export interface TreatyView {
  id: string
  kind: TreatyKind
  from: string
  fromName: string
  to: string
  toName: string
  status: TreatyStatus
  proposedAt: number
  startedAt: number | null
  endedAt: number | null
  /** Seigneur qui l'a rompu, et s'il l'a rompu avant sa durée minimale. */
  brokenBy: string | null
  perjury: boolean
  /** Fin de la durée minimale : le rompre avant fait un parjure. */
  bindingUntil: number | null
  /** Vassalité : prochain tribut, pour le suzerain. */
  nextTributeAt: number | null
}

/** Seigneur de la partie. */
export interface LordView {
  seatId: string
  name: string
  lifestyle: Lifestyle | null
}

/** Onglet Diplomatie d'un seigneur. */
export interface DiplomacyView {
  me: string
  lords: LordView[]
  treaties: TreatyView[]
  /** Traités tenus ou proposés, et le plafond. */
  used: number
  limit: number
  /** Parjure : jusqu'à cet instant, aucune proposition, et des décisions plus chères. */
  perjuredUntil: number | null
}
