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
  village: { icon: 'castle', label: 'Village' },
  wood: { icon: 'wood', label: 'Bois' },
  stone: { icon: 'stone', label: 'Pierre' },
  gold: { icon: 'coin', label: 'Or' },
  food: { icon: 'wheat', label: 'Nourriture' },
  iron: { icon: 'ingot', label: 'Fer' },
  sawmill: { icon: 'saw', label: 'Scierie' },
  quarry: { icon: 'pickaxe', label: 'Carrière' },
  mine: { icon: 'minecart', label: 'Mine' },
  forge: { icon: 'anvil', label: 'Forge' },
  farm: { icon: 'barn', label: 'Ferme' },
  smelter: { icon: 'flame', label: 'Fonderie' },
  barracks: { icon: 'tent', label: 'Caserne' },
  wall: { icon: 'bricks', label: 'Rempart' },
  soldier: { icon: 'helmet', label: 'Fantassin' },
  spearman: { icon: 'spear', label: 'Piquier' },
  archer: { icon: 'bow', label: 'Archer' },
  berserker: { icon: 'double-axe', label: 'Berserker' },
  knight: { icon: 'horse', label: 'Chevalier' },
  guardian: { icon: 'tower-shield', label: 'Gardien' },
  sapper: { icon: 'shovel', label: 'Sapeur' },
  champion: { icon: 'laurel', label: 'Champion' },
  warlord: { icon: 'crowned-helm', label: 'Seigneur de guerre' },
  war: { icon: 'flag', label: 'Guerre' },
  achievements: { icon: 'medal', label: 'Succès' },
  dungeon: { icon: 'swords', label: 'Donjon' },
  hero: { icon: 'shield', label: 'Héros' },
  companion: { icon: 'wisp', label: 'Compagnon' },
  goblin: { icon: 'goblin', label: 'Gobelin' },
  skeleton: { icon: 'skull', label: 'Squelette' },
  troll: { icon: 'troll', label: 'Troll' },
  door: { icon: 'door', label: 'Porte' },
  ranking: { icon: 'trophy', label: 'Classement' },
  market: { icon: 'scales', label: 'Marché' },
  tavern: { icon: 'mug', label: 'Taverne' },
  axe: { icon: 'axe', label: 'Hache' },
  pickaxe: { icon: 'pickaxe', label: 'Pioche' },
  shield: { icon: 'shield', label: 'Bouclier' },
  sword: { icon: 'sword', label: 'Épée' },
  crown: { icon: 'crown', label: 'Couronne' },
}

/** Apparence d'une entité ; une apparence neutre si l'entité n'est pas décrite. */
export const look = (kind: string): Look => theme[kind] ?? { icon: 'star', label: kind }
