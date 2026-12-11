'use client'
import { createContext, useContext, useEffect, useState } from 'react'
import type { Amounts } from './cost'

/**
 * Ressources du joueur, partagées par toutes les pages du jeu : le module Village les fournit,
 * les autres modules (Forge, Marché…) les lisent pour indiquer si un coût est couvert,
 * sans dépendre du Village.
 */
export interface Resources {
  /** Stock extrapolé à un instant ; null tant qu'aucun village n'est fondé ou chargé. */
  stockAt(now: number): Amounts | null
  /** Production par minute. */
  rates?: Amounts
  /** Relit les ressources, après une action qui les a dépensées. */
  refresh(): void
}

export const ResourcesContext = createContext<Resources | null>(null)

/** Heure courante, rafraîchie à l'intervalle donné. */
export function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    // Onglet caché : rien ne s'affiche, l'horloge s'arrête (batterie, processeur).
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') setNow(Date.now())
    }, intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}

/** Stock du joueur, extrapolé deux fois par seconde, sa production et sa relecture. */
export function useResources() {
  const resources = useContext(ResourcesContext)
  const now = useNow(500)
  return {
    stock: resources?.stockAt(now) ?? null,
    rates: resources?.rates,
    refresh: resources?.refresh ?? (() => {}),
  }
}
