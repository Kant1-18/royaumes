/**
 * Catalogue des succès. Chaque succès est débloqué lorsqu'un compteur du joueur atteint un
 * seuil ; les compteurs sont tenus par la projection des succès, à partir du journal.
 * Ce fichier ne contient que des données.
 */

/** Compteurs suivis pour chaque joueur. */
export const METRICS = [
  'villages',
  'upgrades',
  'maxLevel',
  'unitsTrained',
  'raidsWon',
  'raidsRepelled',
  'expeditionsWon',
  'itemsForged',
  'tradesCompleted',
  'tilesClaimed',
  'tilesConquered',
  'coloniesFounded',
] as const
export type Metric = (typeof METRICS)[number]

/**
 * Manière dont un événement modifie un compteur : add ajoute la valeur, max retient la plus
 * grande valeur atteinte (un niveau, par exemple).
 */
export const METRIC_MODE: Record<Metric, 'add' | 'max'> = {
  villages: 'add',
  upgrades: 'add',
  maxLevel: 'max',
  unitsTrained: 'add',
  raidsWon: 'add',
  raidsRepelled: 'add',
  expeditionsWon: 'add',
  itemsForged: 'add',
  tradesCompleted: 'add',
  tilesClaimed: 'add',
  tilesConquered: 'add',
  coloniesFounded: 'add',
}

export interface AchievementDefinition {
  id: string
  label: string
  description: string
  /** Icône du jeu qui représente le succès (src/ui/icons.tsx). */
  glyph: string
  metric: Metric
  threshold: number
}

export const ACHIEVEMENTS: AchievementDefinition[] = [
  {
    id: 'founder',
    label: 'Fondateur',
    description: 'Fonder son village.',
    glyph: 'castle',
    metric: 'villages',
    threshold: 1,
  },
  {
    id: 'builder',
    label: 'Bâtisseur',
    description: 'Réaliser 10 améliorations de bâtiments.',
    glyph: 'bricks',
    metric: 'upgrades',
    threshold: 10,
  },
  {
    id: 'architect',
    label: 'Architecte',
    description: 'Réaliser 100 améliorations de bâtiments.',
    glyph: 'compass',
    metric: 'upgrades',
    threshold: 100,
  },
  {
    id: 'level-25',
    label: 'Cité prospère',
    description: 'Porter un bâtiment au niveau 25.',
    glyph: 'city',
    metric: 'maxLevel',
    threshold: 25,
  },
  {
    id: 'level-100',
    label: 'Merveille du royaume',
    description: 'Porter un bâtiment au niveau 100.',
    glyph: 'star',
    metric: 'maxLevel',
    threshold: 100,
  },
  {
    id: 'recruit',
    label: 'Première recrue',
    description: 'Entraîner une première unité.',
    glyph: 'sword',
    metric: 'unitsTrained',
    threshold: 1,
  },
  {
    id: 'army',
    label: 'Grande armée',
    description: 'Entraîner 250 unités.',
    glyph: 'pennant',
    metric: 'unitsTrained',
    threshold: 250,
  },
  {
    id: 'first-blood',
    label: 'Premier sang',
    description: 'Remporter une attaque contre un autre village.',
    glyph: 'swords',
    metric: 'raidsWon',
    threshold: 1,
  },
  {
    id: 'conqueror',
    label: 'Conquérant',
    description: 'Remporter 10 attaques.',
    glyph: 'crown',
    metric: 'raidsWon',
    threshold: 10,
  },
  {
    id: 'bulwark',
    label: 'Rempart vivant',
    description: 'Repousser une attaque contre son village.',
    glyph: 'shield',
    metric: 'raidsRepelled',
    threshold: 1,
  },
  {
    id: 'adventurer',
    label: 'Aventurier',
    description: 'Gagner une expédition au donjon.',
    glyph: 'key',
    metric: 'expeditionsWon',
    threshold: 1,
  },
  {
    id: 'smith',
    label: 'Forgeron',
    description: 'Mettre un premier objet en fabrication à la forge.',
    glyph: 'hammer',
    metric: 'itemsForged',
    threshold: 1,
  },
  {
    id: 'merchant',
    label: 'Marchand',
    description: 'Conclure un échange au marché.',
    glyph: 'scales',
    metric: 'tradesCompleted',
    threshold: 1,
  },
  {
    id: 'pioneer',
    label: 'Pionnier',
    description: 'Occuper une première case de la carte.',
    glyph: 'flag',
    metric: 'tilesClaimed',
    threshold: 1,
  },
  {
    id: 'landlord',
    label: 'Seigneur des terres',
    description: 'Conquérir 5 cases tenues par un autre joueur.',
    glyph: 'map',
    metric: 'tilesConquered',
    threshold: 5,
  },
  {
    id: 'settler',
    label: 'Colon',
    description: 'Fonder une première colonie.',
    glyph: 'houses',
    metric: 'coloniesFounded',
    threshold: 1,
  },
  {
    id: 'empire',
    label: "Bâtisseur d'empire",
    description: 'Fonder 5 colonies.',
    glyph: 'crown',
    metric: 'coloniesFounded',
    threshold: 5,
  },
]

/** Succès débloqués par un compteur, lorsqu'il passe de before à after. */
export const unlockedBy = (metric: Metric, before: number, after: number) =>
  ACHIEVEMENTS.filter(
    (achievement) =>
      achievement.metric === metric &&
      before < achievement.threshold &&
      after >= achievement.threshold,
  )
