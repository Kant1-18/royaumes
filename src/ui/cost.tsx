import { Entity } from './entity'
import { look } from './theme'

/** Quantités par ressource (ou par objet) : un coût, un stock, une production par minute. */
export type Amounts = Partial<Record<string, number>>

/** Ce qui manque au stock pour couvrir un coût ; un objet vide si tout est couvert. */
export function shortfall(cost: Amounts, stock: Amounts): Amounts {
  const missing: Amounts = {}
  for (const [kind, amount] of Object.entries(cost)) {
    const lack = (amount ?? 0) - Math.floor(stock[kind] ?? 0)
    if (lack > 0) missing[kind] = lack
  }
  return missing
}

/** Vrai si le stock couvre le coût. */
export const affordable = (cost: Amounts, stock: Amounts) =>
  Object.keys(shortfall(cost, stock)).length === 0

/**
 * Temps d'attente avant que la production couvre ce qui manque, en millisecondes ;
 * null si une ressource manquante n'est pas produite.
 */
export function waitFor(missing: Amounts, rates: Amounts | undefined): number | null {
  let wait = 0
  for (const [kind, lack] of Object.entries(missing)) {
    const rate = rates?.[kind] ?? 0
    if (rate <= 0) return null
    wait = Math.max(wait, ((lack ?? 0) / rate) * 60_000)
  }
  return wait
}

/** Nombre compact : 950, 12,4 k, 3,1 M. */
export function compact(n: number) {
  const v = Math.floor(n)
  if (v < 10_000) return v.toLocaleString('fr-FR')
  if (v < 1_000_000)
    return `${(v / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })}\u202fk`
  return `${(v / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })}\u202fM`
}

/** Durée d'attente lisible : « 45 s », « 12 min », « 2 h 05 ». */
function waitLabel(ms: number) {
  const s = Math.ceil(ms / 1000)
  if (s < 60) return `${s} s`
  const min = Math.ceil(s / 60)
  if (min < 60) return `${min} min`
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`
}

/**
 * Coût d'une action, chaque montant marqué selon le stock : couvert (vert) ou manquant
 * (rouge). Sans stock connu, les montants restent neutres.
 */
export function Cost({
  cost,
  stock,
  className,
}: {
  cost: Amounts
  stock?: Amounts | null
  className?: string
}) {
  const entries = Object.entries(cost).filter(([, n]) => (n ?? 0) > 0)
  if (entries.length === 0) return null
  return (
    <span className={className ? `costs ${className}` : 'costs'}>
      {entries.map(([kind, amount]) => {
        const state = !stock ? undefined : (stock[kind] ?? 0) >= (amount ?? 0) ? 'ok' : 'missing'
        return (
          <span key={kind} className="cost" data-state={state}>
            <Entity kind={kind} /> {compact(amount ?? 0)}
          </span>
        )
      })}
    </span>
  )
}

/**
 * Verdict d'un coût, en une ligne : ce qui manque et le temps qu'il faudra pour le produire,
 * ou, sur demande, « Ressources suffisantes ». Annoncé aux lecteurs d'écran sans interrompre.
 */
export function Affordability({
  cost,
  stock,
  rates,
  showOk = false,
}: {
  cost: Amounts
  stock?: Amounts | null
  rates?: Amounts
  /** Affiche aussi le verdict favorable ; par défaut, seuls les manques sont signalés. */
  showOk?: boolean
}) {
  if (!stock) return null
  const missing = shortfall(cost, stock)
  const kinds = Object.keys(missing)
  if (kinds.length === 0) {
    if (!showOk) return null
    return (
      <span className="afford" data-state="ok" aria-live="polite">
        Ressources suffisantes
      </span>
    )
  }
  const wait = waitFor(missing, rates)
  const list = kinds
    .map((kind) => `${compact(missing[kind] ?? 0)} ${look(kind).label.toLowerCase()}`)
    .join(', ')
  return (
    <span className="afford" data-state="missing" aria-live="polite">
      <span>
        Manque {list}
        {wait !== null && wait > 0 && (
          <span className="afford-wait"> · prêt dans {waitLabel(wait)}</span>
        )}
      </span>
    </span>
  )
}
