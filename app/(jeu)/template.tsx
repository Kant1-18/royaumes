import type { ReactNode } from 'react'
import { PageTransition } from '@/ui/motion'

/**
 * Gabarit de l'espace de jeu : contrairement à la mise en page, il est recréé à chaque
 * navigation, ce qui permet d'animer l'entrée de chaque écran.
 */
export default function GameTemplate({ children }: { children: ReactNode }) {
  return <PageTransition>{children}</PageTransition>
}
