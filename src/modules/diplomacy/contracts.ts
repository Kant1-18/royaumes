/**
 * Contrats publics du module Diplomatie : les traités entre seigneurs d'une même partie.
 * Importable par l'interface comme par les autres modules.
 */
import { z } from 'zod'
import type { Lifestyle, TradeRoute } from '@/modules/realm/contracts'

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

/** Contrat de vassalité : part du tribut, ost dû au suzerain, protection due au vassal. */
export const VassalTerms = z.object({
  tribute: z.union([z.literal(0), z.literal(0.1), z.literal(0.2)]),
  ost: z.boolean(),
  protection: z.boolean(),
})
export type VassalTerms = z.infer<typeof VassalTerms>
export const DEFAULT_TERMS: VassalTerms = { tribute: 0.1, ost: false, protection: false }

export const ProposeTreatyInput = z.object({
  to: z.string().min(1).max(200),
  kind: z.enum(TREATY_KINDS),
  /** Vassalité : les clauses du contrat ; à défaut, un tribut de 10 %. */
  terms: VassalTerms.optional(),
})
export type ProposeTreatyInput = z.infer<typeof ProposeTreatyInput>

/** contested : vassalité suspendue par une guerre d'indépendance. */
export type TreatyStatus = 'proposed' | 'active' | 'refused' | 'cancelled' | 'broken' | 'contested'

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
  /** Vassalité : les clauses du contrat. */
  terms: VassalTerms | null
  /** Vassalité : le vassal peut se révolter (il tient au moins autant de bourgs). */
  canRevolt: boolean
}

/** Seigneur de la partie. */
export interface LordView {
  seatId: string
  name: string
  lifestyle: Lifestyle | null
}

// ---------------------------------------------------------------------------
// Règles féodales (nouvelles parties) : revendications, guerres, tributs exigés
// ---------------------------------------------------------------------------

/** Revendication : prix en prestige, et temps de forge (moitié moins en Intrigue). */
export const CLAIM_PRESTIGE = 100
export const CLAIM_MS = 24 * 3_600_000
/** Guerre sans revendication (vassaliser, humilier) : son prix en prestige. */
export const UNJUST_WAR_PRESTIGE = 100
/** Durée maximale d'une guerre, puis la trêve qui la suit. */
export const WAR_MS = 7 * 24 * 3_600_000
export const TRUCE_MS = 72 * 3_600_000
/** Score de guerre qui permet d'imposer la paix, et ce que rapporte chaque bataille. */
export const ENFORCE_SCORE = 50
export const SCORE_RAID = 10
export const SCORE_CONQUEST = 25
export const SCORE_LOST = 5
/** Prestige du vainqueur et du vaincu ; davantage pour une humiliation. */
export const WAR_PRESTIGE = 100
export const HUMILIATION_PRESTIGE = 250
export const WHITE_PEACE_PRESTIGE = 25
/** Tribut exigé (comte) : prix, part des ressources, délai de réponse, délai entre deux. */
export const DEMAND_PRESTIGE = 50
export const DEMAND_SHARE = 0.1
export const DEMAND_MS = 24 * 3_600_000
export const DEMAND_RANK = 3

export const WAR_GOALS = ['conquest', 'vassalize', 'humiliate', 'independence'] as const
export type WarGoal = (typeof WAR_GOALS)[number]

export const WAR_GOAL_TEXTS: Record<WarGoal, { name: string; rule: string }> = {
  conquest: {
    name: 'Conquête',
    rule: 'Demande une revendication sur la ville. Victorieux, vous la prenez (une capitale : son seigneur devient votre vassal).',
  },
  vassalize: {
    name: 'Soumission',
    rule: `Victorieux, le vaincu devient votre vassal. Sans revendication : ${UNJUST_WAR_PRESTIGE} de prestige.`,
  },
  humiliate: {
    name: 'Humiliation',
    rule: `Victorieux, vous prenez du prestige au vaincu. Sans revendication : ${UNJUST_WAR_PRESTIGE} de prestige.`,
  },
  independence: {
    name: 'Indépendance',
    rule: 'Le vassal qui l’emporte rompt sa vassalité sans parjure.',
  },
}

export const ForgeClaimInput = z.object({
  target: z.string().min(1).max(200),
  site: z.string().min(1).max(20),
})
export const DeclareWarInput = z.object({
  target: z.string().min(1).max(200),
  goal: z.enum(['conquest', 'vassalize', 'humiliate']),
  claimId: z.string().min(1).max(200).optional(),
})
export const WAR_ACTIONS = ['enforce', 'capitulate', 'offer', 'accept', 'withdraw'] as const
export type WarAction = (typeof WAR_ACTIONS)[number]
export const DemandTributeInput = z.object({ target: z.string().min(1).max(200) })

/** Ville d'un seigneur : sa capitale, ou un bourg. */
export interface SiteView {
  site: string
  name: string
  capital: boolean
}

/** Ce que la cour sait d'un autre seigneur. */
export interface ProfileView {
  seatId: string
  rank: number
  prestige: number
  boroughs: number
  sites: SiteView[]
}

export interface ClaimView {
  id: string
  seat: string
  target: string
  targetName: string
  site: string
  siteName: string
  readyAt: number
  status: 'forging' | 'ready' | 'used'
}

export type WarOutcome = 'victory' | 'defeat' | 'white'

export interface WarView {
  id: string
  goal: WarGoal
  attacker: string
  attackerName: string
  defender: string
  defenderName: string
  site: string | null
  siteName: string | null
  attackers: string[]
  defenders: string[]
  /** Score du point de vue de l'attaquant, de −100 à 100. */
  score: number
  startedAt: number
  endsAt: number
  endedAt: number | null
  outcome: WarOutcome | null
  /** Paix blanche proposée par ce seigneur. */
  peaceOffer: string | null
}

export interface DemandView {
  id: string
  from: string
  fromName: string
  to: string
  toName: string
  at: number
  expiresAt: number
  status: 'pending' | 'paid' | 'refused'
}

/** Partie féodale du tableau de la Diplomatie. */
export interface CourtView {
  /** Routes commerciales des villes du seigneur, et l'or par minute qu'elles rapportent. */
  routes: TradeRoute[]
  tradeGold: number
  rank: number
  prestige: number
  profiles: ProfileView[]
  claims: ClaimView[]
  wars: WarView[]
  demands: DemandView[]
  /** Prochaine exigence de tribut possible. */
  nextDemandAt: number
  /** Trêves en cours : jusqu'à quand, avec quel seigneur. */
  truces: { seat: string; until: number }[]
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
  /** Règles féodales (nouvelles parties) : revendications, guerres, tributs ; null sinon. */
  court: CourtView | null
}
