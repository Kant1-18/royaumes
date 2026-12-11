import type { IconName } from './icons'

/**
 * Couche de thème : l'apparence de chaque entité du jeu est définie ici, et nulle part ailleurs.
 * Les composants n'affichent jamais un symbole en dur : ils demandent l'apparence
 * d'une entité par son identifiant. Les icônes sont celles du jeu (icons.tsx), dessinées en
 * SVG : elles ne dépendent pas des emojis du système.
 */
export interface Look {
  /** Icône affichée. */
  icon: IconName
  /** Libellé en français, lu par les lecteurs d'écran et affiché au survol. */
  label: string
}

export const theme: Record<string, Look> = {
  village: { icon: 'gi-castle', label: 'Village' },
  wood: { icon: 'gi-wood', label: 'Bois' },
  stone: { icon: 'gi-stone', label: 'Pierre' },
  gold: { icon: 'gi-gold', label: 'Or' },
  food: { icon: 'gi-food', label: 'Nourriture' },
  iron: { icon: 'gi-iron', label: 'Fer' },
  sawmill: { icon: 'gi-sawmill', label: 'Scierie' },
  quarry: { icon: 'gi-quarry', label: 'Carrière' },
  mine: { icon: 'gi-mine', label: 'Mine' },
  forge: { icon: 'gi-forge', label: 'Forge' },
  farm: { icon: 'gi-farm', label: 'Ferme' },
  smelter: { icon: 'gi-smelter', label: 'Fonderie' },
  barracks: { icon: 'gi-barracks', label: 'Caserne' },
  wall: { icon: 'gi-wall', label: 'Rempart' },
  harbor: { icon: 'ship', label: 'Port' },
  library: { icon: 'columns', label: 'Bibliothèque' },
  science: { icon: 'star', label: 'Savoir' },
  chapel: { icon: 'chapel', label: 'Chapelle' },
  piety: { icon: 'cross', label: 'Piété' },
  prestige: { icon: 'laurel', label: 'Prestige' },
  court: { icon: 'crown', label: 'Cour' },
  soldier: { icon: 'gi-soldier', label: 'Fantassin' },
  spearman: { icon: 'gi-spearman', label: 'Piquier' },
  archer: { icon: 'gi-archer', label: 'Archer' },
  berserker: { icon: 'gi-berserker', label: 'Berserker' },
  knight: { icon: 'gi-knight', label: 'Chevalier' },
  guardian: { icon: 'gi-guardian', label: 'Gardien' },
  sapper: { icon: 'gi-sapper', label: 'Sapeur' },
  champion: { icon: 'gi-champion', label: 'Champion' },
  warlord: { icon: 'gi-warlord', label: 'Seigneur de guerre' },
  settler: { icon: 'houses', label: 'Colon' },
  transport: { icon: 'ship', label: 'Navire de transport' },
  warship: { icon: 'galley', label: 'Navire de guerre' },
  war: { icon: 'map', label: 'Carte' },
  diplomacy: { icon: 'pennant', label: 'Diplomatie' },
  achievements: { icon: 'medal', label: 'Succès' },
  hero: { icon: 'shield', label: 'Héros' },
  companion: { icon: 'wisp', label: 'Compagnon' },
  goblin: { icon: 'goblin', label: 'Gobelin' },
  skeleton: { icon: 'skull', label: 'Squelette' },
  troll: { icon: 'troll', label: 'Troll' },
  door: { icon: 'door', label: 'Porte' },
  ranking: { icon: 'trophy', label: 'Classement' },
  market: { icon: 'scales', label: 'Marché' },
  axe: { icon: 'gi-axe', label: 'Hache' },
  pickaxe: { icon: 'gi-pickaxe', label: 'Pioche' },
  shield: { icon: 'gi-shield', label: 'Bouclier' },
  sword: { icon: 'gi-sword', label: 'Épée' },
  crown: { icon: 'gi-crown', label: 'Couronne' },
}

/** Apparence d'une entité ; une apparence neutre si l'entité n'est pas décrite. */
export const look = (kind: string): Look => theme[kind] ?? { icon: 'star', label: kind }
