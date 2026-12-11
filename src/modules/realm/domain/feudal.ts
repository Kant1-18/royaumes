/**
 * Règles féodales des nouvelles parties, à la manière de Crusader Kings, en TypeScript pur :
 * prestige et piété, gouverneurs des bourgs et leur loyauté, conseil du royaume, et
 * événements aléatoires. Ce fichier ne tient que des données et des calculs sans état : le
 * domaine du Village (village.ts) les applique.
 */
import type { Army, Stock } from './catalog'

// ---------------------------------------------------------------------------
// Prestige et piété
// ---------------------------------------------------------------------------

/** Prestige gagné (ou perdu) à chaque fait d'armes ou de gouvernement. */
export const PRESTIGE = {
  /** Étape d'unification d'un territoire. */
  unified: 50,
  /** Raid victorieux, raid repoussé. */
  raidWon: 15,
  raidLost: -10,
  defended: 20,
  defenseLost: -10,
  /** Case de la carte prise à un autre seigneur. */
  tileWon: 3,
  /** Bourg pris, bourg perdu, capitale perdue. */
  boroughTaken: 100,
  boroughLost: -100,
  capitalLost: -200,
  /** Grand festin. */
  feast: 30,
  /** Parjure : rupture d'un traité avant son terme. */
  perjury: -100,
  /** Révolte matée, sécession d'un bourg. */
  revoltQuelled: 50,
  secession: -50,
} as const

/** Piété produite par minute par chaque niveau de chapelle, et par la capitale. */
export const CHAPEL_PIETY = 0.05
export const BASE_PIETY = 0.01

/** Lignes gardées au journal du prestige. */
export const LEDGER_KEPT = 15

/** Ligne du journal du prestige et de la piété. */
export interface LedgerEntry {
  at: number
  prestige: number
  piety: number
  reason: string
}

// ---------------------------------------------------------------------------
// Décisions féodales : leur coût en prestige et en piété, et ce qu'elles rapportent
// ---------------------------------------------------------------------------

/** Aumône : or donné aux pauvres, contre de la piété. */
export const ALMS_GOLD = 500
export const ALMS_PIETY = 60
/** Pèlerinage : piété et prestige, mais la production baisse pendant l'absence du seigneur. */
export const PILGRIMAGE_COST: Partial<Stock> = { food: 1000, gold: 300 }
export const PILGRIMAGE_PIETY = 200
export const PILGRIMAGE_PRESTIGE = 50
export const PILGRIMAGE_MALUS = 0.8
export const PILGRIMAGE_MS = 12 * 3_600_000
/** Château (baron) : un niveau de rempart de plus, et +20 % de défense pour de bon. */
export const CASTLE_COST: Partial<Stock> = { stone: 3000, wood: 1500 }
export const CASTLE_PRESTIGE = 150
export const CASTLE_DEFENSE = 1.2
/** Ban ducal (duc) : des fantassins levés par bourg, sans nourriture. */
export const DUCAL_LEVY_PRESTIGE = 100
export const DUCAL_LEVY_PER_BOROUGH = 20
/** Couronnement (roi) : +10 % de production pour de bon, et du prestige. */
export const CORONATION_COST: Partial<Stock> = { gold: 3000 }
export const CORONATION_PIETY = 500
export const CORONATION_PRESTIGE = 300
export const CORONATION_BONUS = 1.1
/** Réforme impériale (empereur) : les gouverneurs sont plus loyaux, pour de bon. */
export const REFORM_PRESTIGE = 1000
export const REFORM_LOYALTY = 10

// ---------------------------------------------------------------------------
// Gouverneurs des bourgs
// ---------------------------------------------------------------------------

export const GOVERNOR_TRAITS = [
  'loyal',
  'greedy',
  'ambitious',
  'builder',
  'soldier',
  'scholar',
  'cunning',
  'pious',
] as const
export type GovernorTrait = (typeof GOVERNOR_TRAITS)[number]

export const TRAIT_TEXTS: Record<GovernorTrait, { name: string; effect: string }> = {
  loyal: { name: 'Loyal', effect: '+20 de loyauté' },
  greedy: { name: 'Avide', effect: '+20 % de production du bourg, −15 de loyauté' },
  ambitious: { name: 'Ambitieux', effect: '−10 de loyauté ; excellent chancelier' },
  builder: {
    name: 'Bâtisseur',
    effect: 'Bâtiments du bourg 20 % moins chers ; excellent intendant',
  },
  soldier: { name: 'Bon soldat', effect: '+25 % de défense du bourg ; excellent maréchal' },
  scholar: { name: 'Érudit', effect: '+0,5 Savoir par minute ; excellent érudit du conseil' },
  cunning: { name: 'Rusé', effect: 'Excellent maître-espion' },
  pious: { name: 'Pieux', effect: '+3 piété par heure, +5 de loyauté si vous êtes pieux' },
}

/** Gouverneur d'un bourg : nommé par le seigneur, plus ou moins loyal. */
export interface Governor {
  name: string
  traits: GovernorTrait[]
  /** Loyauté (0 à 100) à l'instant at ; elle tend vers son équilibre. */
  loyalty: number
  at: number
  /** Ajustement durable de son équilibre (événements, renvoi…). */
  mood?: number
}

/** Loyauté d'un nouveau gouverneur, et vitesse à laquelle elle tend vers son équilibre. */
export const GOVERNOR_LOYALTY = 60
export const LOYALTY_DRIFT_PER_HOUR = 2
/** Sous ce seuil, le gouverneur peut faire sécession. */
export const SECESSION_LOYALTY = 20
/** Chance de sécession à chaque battement, pour un gouverneur déloyal. */
export const SECESSION_CHANCE = 0.15
/** Renvoyer un gouverneur coûte du prestige. */
export const DISMISS_PRESTIGE = 50
/** Rebelles qui s'ajoutent à la garnison d'un bourg en sécession. */
export const REBEL_LEVY: Partial<Army> = { soldier: 30, spearman: 10 }

const FIRST_NAMES = [
  'Aymeric',
  'Béatrice',
  'Clothaire',
  'Daubert',
  'Éléonore',
  'Foulques',
  'Gauvain',
  'Héloïse',
  'Isembard',
  'Jehanne',
  'Lothaire',
  'Mahaut',
  'Normand',
  'Odile',
  'Perceval',
  'Raoul',
  'Sibylle',
  'Thibaut',
  'Ursule',
  'Yolande',
]
const EPITHETS = [
  'le Hardi',
  'le Pieux',
  'au Court-Nez',
  'le Juste',
  'Sans-Terre',
  'le Roux',
  'la Sage',
  'le Bref',
  'de Montfort',
  'd’Aubrac',
  'de Laval',
  'le Bel',
]

/** Empreinte stable d'un texte. */
export function hashOf(text: string, salt = 0): number {
  let h = (0x811c9dc5 ^ salt) >>> 0
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0
  return (h ^ (h >>> 13)) >>> 0
}

/** Gouverneur tiré d'une graine : son nom et un ou deux traits, toujours les mêmes. */
export function governorFor(seed: string, at: number): Governor {
  const h = hashOf(seed)
  const name = `${FIRST_NAMES[h % FIRST_NAMES.length]} ${EPITHETS[(h >>> 8) % EPITHETS.length]}`
  const first = GOVERNOR_TRAITS[(h >>> 12) % GOVERNOR_TRAITS.length] as GovernorTrait
  const traits: GovernorTrait[] = [first]
  if ((h >>> 20) % 2 === 0) {
    const second = GOVERNOR_TRAITS[(h >>> 22) % GOVERNOR_TRAITS.length] as GovernorTrait
    // Un loyal n'est pas aussi avide ou ambitieux, ni deux fois le même trait.
    const clash = (a: GovernorTrait, b: GovernorTrait) =>
      a === b ||
      (a === 'loyal' && (b === 'greedy' || b === 'ambitious')) ||
      (b === 'loyal' && (a === 'greedy' || a === 'ambitious'))
    if (!clash(first, second)) traits.push(second)
  }
  return { name, traits, loyalty: GOVERNOR_LOYALTY, at }
}

/** Loyauté tendue vers son équilibre pendant le temps écoulé. */
export function driftLoyalty(loyalty: number, target: number, from: number, to: number) {
  const hours = Math.max(0, to - from) / 3_600_000
  const step = LOYALTY_DRIFT_PER_HOUR * hours
  const next =
    loyalty < target ? Math.min(target, loyalty + step) : Math.max(target, loyalty - step)
  return Math.max(0, Math.min(100, next))
}

// ---------------------------------------------------------------------------
// Conseil du royaume
// ---------------------------------------------------------------------------

export const COUNCIL_SEATS = ['chancellor', 'marshal', 'steward', 'spymaster', 'scholar'] as const
export type CouncilSeat = (typeof COUNCIL_SEATS)[number]

/** Siéger au conseil rend un gouverneur plus loyal. */
export const COUNCIL_LOYALTY = 15

/** Chaque siège, son trait de prédilection (qui double son effet) et son effet. */
export const COUNCIL_TEXTS: Record<
  CouncilSeat,
  { name: string; trait: GovernorTrait; effect: string; strong: string }
> = {
  chancellor: {
    name: 'Chancelier',
    trait: 'ambitious',
    effect: '+10 % de prestige gagné',
    strong: '+20 % de prestige gagné',
  },
  marshal: {
    name: 'Maréchal',
    trait: 'soldier',
    effect: '+5 % d’attaque',
    strong: '+10 % d’attaque',
  },
  steward: {
    name: 'Intendant',
    trait: 'builder',
    effect: '+5 % de production',
    strong: '+10 % de production',
  },
  spymaster: {
    name: 'Maître-espion',
    trait: 'cunning',
    effect: '+10 % de butin',
    strong: '+20 % de butin, et le détail des armées ennemies',
  },
  scholar: {
    name: 'Érudit',
    trait: 'scholar',
    effect: '+10 % de Savoir',
    strong: '+20 % de Savoir',
  },
}

/** Effets du conseil, comme ceux d'un mode de vie : chaque facteur multiplie sa grandeur. */
export interface CouncilEffects {
  prestige: number
  attack: number
  production: number
  loot: number
  science: number
  seesArmies: boolean
}

/** Effets d'un conseil, d'après les traits de ses titulaires (absents : siège vide). */
export function councilEffects(
  members: Partial<Record<CouncilSeat, readonly GovernorTrait[]>>,
): CouncilEffects {
  const strength = (seat: CouncilSeat) => {
    const traits = members[seat]
    if (!traits) return 0
    return traits.includes(COUNCIL_TEXTS[seat].trait) ? 2 : 1
  }
  return {
    prestige: 1 + 0.1 * strength('chancellor'),
    attack: 1 + 0.05 * strength('marshal'),
    production: 1 + 0.05 * strength('steward'),
    loot: 1 + 0.1 * strength('spymaster'),
    science: 1 + 0.1 * strength('scholar'),
    seesArmies: strength('spymaster') === 2,
  }
}

// ---------------------------------------------------------------------------
// Événements aléatoires : une carte à choix, de temps en temps
// ---------------------------------------------------------------------------

/** Délai minimal entre deux événements, chance à chaque battement, et délai de réponse. */
export const CARD_GAP_MS = 12 * 3_600_000
export const CARD_CHANCE = 0.1
export const CARD_MS = 24 * 3_600_000

/** Effet d'un choix : ressources, armée, prestige, piété, loyauté, production passagère. */
export interface CardEffect {
  stock?: Partial<Stock>
  units?: Partial<Army>
  prestige?: number
  piety?: number
  science?: number
  /** Loyauté de tous les gouverneurs, ou du seul gouverneur concerné (governor). */
  loyalty?: number
  governorLoyalty?: number
  /** Production multipliée par factor pendant hours heures. */
  modifier?: { factor: number; hours: number; label: string }
}

/** Ce qu'un événement sait du village pour chiffrer ses choix. */
export interface CardContext {
  /** Production d'une heure, de chaque ressource. */
  hourly: Stock
  /** Gouverneur concerné, s'il y en a un. */
  governor: string | null
}

export interface CardChoice {
  label: string
  effect: (ctx: CardContext) => CardEffect
}

export interface CardDefinition {
  title: string
  text: (ctx: CardContext) => string
  /** Demande au moins un bourg (un gouverneur concerné). */
  governor?: true
  choices: CardChoice[]
  /** Choix appliqué sans réponse : il ne coûte jamais rien. */
  fallback: number
}

const hours = (ctx: CardContext, resource: keyof Stock, n: number) =>
  Math.max(n > 0 ? 50 : 0, Math.round(ctx.hourly[resource] * n))

export const CARDS = {
  harvest: {
    title: 'Une récolte exceptionnelle',
    text: () => 'Les greniers débordent : jamais on n’a vu pareille moisson.',
    choices: [
      { label: 'Engranger', effect: (c) => ({ stock: { food: hours(c, 'food', 8) } }) },
      {
        label: 'Distribuer au peuple',
        effect: (c) => ({ stock: { food: hours(c, 'food', 4) }, loyalty: 8 }),
      },
    ],
    fallback: 0,
  },
  plague: {
    title: 'Une épidémie',
    text: (c) => `La fièvre frappe le bourg de ${c.governor ?? 'votre gouverneur'}.`,
    governor: true,
    choices: [
      {
        label: 'Soigner les malades',
        effect: (c) => ({
          stock: { food: -hours(c, 'food', 3), gold: -hours(c, 'gold', 2) },
          piety: 30,
          governorLoyalty: 10,
        }),
      },
      {
        label: 'Isoler le bourg',
        effect: () => ({
          modifier: { factor: 0.85, hours: 12, label: 'Quarantaine' },
          governorLoyalty: -10,
        }),
      },
    ],
    fallback: 1,
  },
  pilgrim: {
    title: 'Un pèlerin miraculeux',
    text: () => 'Un pèlerin guérit les malades aux portes de votre capitale.',
    choices: [
      {
        label: 'L’accueillir à la cour',
        effect: (c) => ({ stock: { gold: -hours(c, 'gold', 1) }, piety: 60 }),
      },
      { label: 'L’ignorer', effect: () => ({}) },
    ],
    fallback: 1,
  },
  caravan: {
    title: 'Une caravane de marchands',
    text: () => 'Des marchands venus de loin demandent à commercer.',
    choices: [
      {
        label: 'Commercer',
        effect: (c) => ({
          stock: { wood: -hours(c, 'wood', 2), gold: hours(c, 'gold', 3) },
        }),
      },
      {
        label: 'Les taxer lourdement',
        effect: (c) => ({ stock: { gold: hours(c, 'gold', 1) }, prestige: -10 }),
      },
    ],
    fallback: 1,
  },
  mercenaries: {
    title: 'Une compagnie de mercenaires',
    text: () => 'Une compagnie franche offre ses épées.',
    choices: [
      {
        label: 'Les engager',
        effect: (c) => ({ stock: { gold: -hours(c, 'gold', 3) }, units: { soldier: 40 } }),
      },
      { label: 'Les renvoyer', effect: () => ({}) },
    ],
    fallback: 1,
  },
  landclaim: {
    title: 'Un gouverneur réclame des terres',
    text: (c) => `${c.governor ?? 'Un gouverneur'} réclame des terres et des bois pour son bourg.`,
    governor: true,
    choices: [
      {
        label: 'Accorder',
        effect: (c) => ({
          stock: { wood: -hours(c, 'wood', 2), stone: -hours(c, 'stone', 2) },
          governorLoyalty: 20,
        }),
      },
      { label: 'Refuser', effect: () => ({ governorLoyalty: -15 }) },
    ],
    fallback: 1,
  },
  plot: {
    title: 'Un complot à la cour',
    text: () => 'Vos espions surprennent des conciliabules dans les couloirs.',
    choices: [
      {
        label: 'Démasquer les conjurés',
        effect: (c) => ({ stock: { gold: -hours(c, 'gold', 2) }, prestige: 30 }),
      },
      { label: 'Laisser faire', effect: () => ({ loyalty: -10, prestige: -20 }) },
    ],
    fallback: 1,
  },
  bandits: {
    title: 'Des brigands sur les routes',
    text: () => 'Des brigands détroussent vos convois.',
    choices: [
      {
        label: 'Envoyer la troupe',
        effect: (c) => ({ stock: { food: -hours(c, 'food', 1) }, prestige: 20 }),
      },
      {
        label: 'Fermer les yeux',
        effect: (c) => ({ stock: { wood: -hours(c, 'wood', 2) }, prestige: -10 }),
      },
    ],
    fallback: 1,
  },
  tournament: {
    title: 'Un tournoi',
    text: () => 'Vos chevaliers brûlent de jouter devant toute la noblesse.',
    choices: [
      {
        label: 'Organiser un grand tournoi',
        effect: (c) => ({
          stock: { gold: -hours(c, 'gold', 2), food: -hours(c, 'food', 2) },
          prestige: 60,
        }),
      },
      { label: 'Décliner', effect: () => ({ prestige: -5 }) },
    ],
    fallback: 1,
  },
  relic: {
    title: 'Une sainte relique',
    text: () => 'Un moine vous propose la relique d’un saint.',
    choices: [
      {
        label: 'L’acheter',
        effect: (c) => ({ stock: { gold: -hours(c, 'gold', 3) }, piety: 90 }),
      },
      { label: 'Refuser', effect: () => ({}) },
    ],
    fallback: 1,
  },
  drought: {
    title: 'La sécheresse',
    text: () => 'Le ciel reste sec depuis des semaines.',
    choices: [
      {
        label: 'Rationner',
        effect: () => ({ modifier: { factor: 0.9, hours: 24, label: 'Rationnement' } }),
      },
      { label: 'Acheter du grain', effect: (c) => ({ stock: { gold: -hours(c, 'gold', 2) } }) },
    ],
    fallback: 0,
  },
  scholarVisit: {
    title: 'Un savant de passage',
    text: () => 'Un savant demande l’hospitalité de votre bibliothèque.',
    choices: [
      {
        label: 'L’accueillir',
        effect: (c) => ({ stock: { gold: -hours(c, 'gold', 1) }, science: 150, prestige: 10 }),
      },
      { label: 'Le congédier', effect: () => ({}) },
    ],
    fallback: 1,
  },
  comet: {
    title: 'Une comète dans le ciel',
    text: () => 'Une comète traverse le ciel : chacun y lit un présage.',
    choices: [
      { label: 'Un signe divin', effect: () => ({ piety: 40 }) },
      { label: 'Un signe de grandeur', effect: () => ({ prestige: 40 }) },
    ],
    fallback: 0,
  },
  wedding: {
    title: 'Un mariage à la cour',
    text: () => 'Une de vos cousines épouse un jeune seigneur.',
    choices: [
      {
        label: 'Des noces fastueuses',
        effect: (c) => ({
          stock: { food: -hours(c, 'food', 3), gold: -hours(c, 'gold', 2) },
          prestige: 50,
          loyalty: 10,
        }),
      },
      { label: 'Des noces modestes', effect: () => ({ prestige: 10 }) },
    ],
    fallback: 1,
  },
  fire: {
    title: 'Un incendie',
    text: () => 'Un incendie ravage un quartier de la capitale.',
    choices: [
      {
        label: 'Rebâtir aussitôt',
        effect: (c) => ({
          stock: { wood: -hours(c, 'wood', 2), stone: -hours(c, 'stone', 2) },
        }),
      },
      {
        label: 'Laisser les ruines',
        effect: () => ({ modifier: { factor: 0.9, hours: 12, label: 'Ruines' } }),
      },
    ],
    fallback: 1,
  },
  heretics: {
    title: 'Des hérétiques',
    text: () => 'Des prêcheurs hérétiques attirent les foules.',
    choices: [
      { label: 'Les persécuter', effect: () => ({ piety: 40, loyalty: -10 }) },
      {
        label: 'Les tolérer',
        effect: () => ({
          piety: -20,
          modifier: { factor: 1.05, hours: 24, label: 'Tolérance' },
        }),
      },
    ],
    fallback: 1,
  },
} satisfies Record<string, CardDefinition>

export type CardKind = keyof typeof CARDS
export const CARD_KINDS = Object.keys(CARDS) as CardKind[]

/** Production passagère : un facteur entre deux instants. */
export interface Modifier {
  factor: number
  from: number
  until: number
  label: string
}

/** Événement en attente d'une réponse du seigneur. */
export interface PendingCard {
  cardId: string
  kind: CardKind
  at: number
  expiresAt: number
  /** Bourg du gouverneur concerné. */
  colonyId?: string
}
