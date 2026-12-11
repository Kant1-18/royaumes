import type { Lifestyle } from './catalog'

/**
 * Effets d'un mode de vie, choisi à l'entrée dans une partie. Chaque facteur multiplie la
 * grandeur qu'il nomme ; 1 la laisse telle quelle.
 */
export interface LifestyleEffects {
  /** Force d'attaque des armées du joueur. */
  attack: number
  /** Durée d'entraînement à la caserne. */
  training: number
  /** Coût en vivres de la levée du ban. */
  levyCost: number
  /** Production de toutes les ressources. */
  production: number
  /** Coût des bâtiments, de la capitale comme des bourgs. */
  buildCost: number
  /** Or rapporté par l'impôt. */
  tax: number
  /** Butin emporté par un raid victorieux. */
  loot: number
  /** Délai avant de reprendre une décision. */
  cooldown: number
  /** Savoir produit (règles Civ). */
  science: number
  /** Coût de fondation d'une colonie. */
  colonyCost: number
  /** Traités que le joueur peut tenir en plus du nombre ordinaire. */
  extraTreaties: number
  /** Pénalité de rupture anticipée d'un traité. */
  breakPenalty: number
  /** Le joueur voit l'armée des capitales adverses. */
  seesArmies: boolean
}

const NEUTRAL: LifestyleEffects = {
  attack: 1,
  training: 1,
  levyCost: 1,
  production: 1,
  buildCost: 1,
  tax: 1,
  loot: 1,
  cooldown: 1,
  science: 1,
  colonyCost: 1,
  extraTreaties: 0,
  breakPenalty: 1,
  seesArmies: false,
}

const EFFECTS: Record<Lifestyle, Partial<LifestyleEffects>> = {
  martial: { attack: 1.15, training: 0.8, levyCost: 0.7 },
  stewardship: { production: 1.15, buildCost: 0.85, tax: 1.5 },
  diplomacy: { extraTreaties: 2, breakPenalty: 0.5 },
  intrigue: { loot: 1.25, seesArmies: true },
  learning: { cooldown: 0.7, colonyCost: 0.8, science: 1.3 },
}

/** Effets du mode de vie d'un joueur ; sans mode de vie (ancienne partie), aucun. */
export function effectsOf(lifestyle: Lifestyle | undefined | null): LifestyleEffects {
  return lifestyle ? { ...NEUTRAL, ...EFFECTS[lifestyle] } : NEUTRAL
}

/** Présentation de chaque mode de vie, et de ses bonus. */
export const LIFESTYLE_TEXTS: Record<Lifestyle, { name: string; bonus: string }> = {
  martial: {
    name: 'Martial',
    bonus: '+15 % d’attaque, entraînement 20 % plus rapide, levée du ban moins chère',
  },
  stewardship: {
    name: 'Intendance',
    bonus: '+15 % de production, bâtiments 15 % moins chers, impôt majoré',
  },
  diplomacy: {
    name: 'Diplomatie',
    bonus: 'Deux traités de plus, rupture moins pénalisée',
  },
  intrigue: {
    name: 'Intrigue',
    bonus: 'Armées et remparts rivaux dévoilés, raids qui pillent 25 % de plus',
  },
  learning: {
    name: 'Érudition',
    bonus: 'Délais des décisions réduits de 30 %, colonies 20 % moins chères, Savoir +30 %',
  },
}
