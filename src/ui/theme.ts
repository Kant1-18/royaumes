/**
 * Couche de thème : l'apparence de chaque entité du jeu est définie ici, et nulle part ailleurs.
 * Les composants n'affichent jamais un symbole en dur : ils demandent l'apparence
 * d'une entité par son identifiant. Changer de direction artistique, par exemple
 * remplacer les symboles par des images, ne demande de modifier que ce fichier.
 */
export interface Look {
  /** Symbole affiché. */
  glyph: string
  /** Libellé en français, lu par les lecteurs d'écran et affiché au survol. */
  label: string
}

export const theme: Record<string, Look> = {
  village: { glyph: '🏰', label: 'Village' },
  wood: { glyph: '🪵', label: 'Bois' },
  stone: { glyph: '🪨', label: 'Pierre' },
  gold: { glyph: '🪙', label: 'Or' },
  food: { glyph: '🌾', label: 'Nourriture' },
  iron: { glyph: '⛓️', label: 'Fer' },
  sawmill: { glyph: '🪚', label: 'Scierie' },
  quarry: { glyph: '⛏️', label: 'Carrière' },
  mine: { glyph: '⚒️', label: 'Mine' },
  forge: { glyph: '🔨', label: 'Forge' },
  farm: { glyph: '🧺', label: 'Ferme' },
  smelter: { glyph: '🔥', label: 'Fonderie' },
  barracks: { glyph: '⛺', label: 'Caserne' },
  wall: { glyph: '🧱', label: 'Rempart' },
  soldier: { glyph: '🪖', label: 'Fantassin' },
  spearman: { glyph: '🔱', label: 'Piquier' },
  archer: { glyph: '🏹', label: 'Archer' },
  berserker: { glyph: '🐺', label: 'Berserker' },
  knight: { glyph: '🐎', label: 'Chevalier' },
  guardian: { glyph: '🐢', label: 'Gardien' },
  sapper: { glyph: '⛏️', label: 'Sapeur' },
  champion: { glyph: '🦁', label: 'Champion' },
  warlord: { glyph: '🤴', label: 'Seigneur de guerre' },
  war: { glyph: '🚩', label: 'Guerre' },
  achievements: { glyph: '🎖️', label: 'Succès' },
  dungeon: { glyph: '⚔️', label: 'Donjon' },
  hero: { glyph: '🛡️', label: 'Héros' },
  companion: { glyph: '🤖', label: 'Compagnon' },
  goblin: { glyph: '👺', label: 'Gobelin' },
  skeleton: { glyph: '💀', label: 'Squelette' },
  troll: { glyph: '👹', label: 'Troll' },
  door: { glyph: '🚪', label: 'Porte' },
  ranking: { glyph: '🏆', label: 'Classement' },
  market: { glyph: '⚖️', label: 'Marché' },
  tavern: { glyph: '🍺', label: 'Taverne' },
  axe: { glyph: '🪓', label: 'Hache' },
  pickaxe: { glyph: '🛠️', label: 'Pioche' },
  shield: { glyph: '🛡️', label: 'Bouclier' },
  sword: { glyph: '🗡️', label: 'Épée' },
  crown: { glyph: '👑', label: 'Couronne' },
}

/** Apparence d'une entité ; une apparence neutre si l'entité n'est pas décrite. */
export const look = (kind: string): Look => theme[kind] ?? { glyph: '?', label: kind }
