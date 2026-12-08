'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import { authClient } from '@/platform/auth/client'
import { Entity } from './entity'
import { MotionProvider, motion, SPRING } from './motion'

/** Liens de navigation : chaque module ajouté au jeu y reçoit une entrée. */
export const NAV = [
  { href: '/village', kind: 'village', label: 'Village' },
  { href: '/dungeon', kind: 'dungeon', label: 'Donjon' },
  { href: '/ranking', kind: 'ranking', label: 'Classement' },
  { href: '/market', kind: 'market', label: 'Marché' },
  { href: '/forge', kind: 'forge', label: 'Forge' },
  { href: '/tavern', kind: 'tavern', label: 'Taverne' },
  { href: '/war', kind: 'war', label: 'Guerre' },
  { href: '/achievements', kind: 'achievements', label: 'Succès' },
]

/** Cadre de l'espace de jeu : navigation, nom du joueur, accès à ses données et déconnexion. */
export function AppShell({ userName, children }: { userName: string; children: ReactNode }) {
  const pathname = usePathname()

  async function signOut() {
    // La session est supprimée côté serveur, puis la page est entièrement rechargée,
    // afin qu'aucun état de la session précédente ne subsiste dans le navigateur.
    await authClient.signOut()
    window.location.href = '/login'
  }

  return (
    <MotionProvider>
      <motion.nav
        className="nav"
        aria-label="Navigation principale"
        initial={{ opacity: 0, y: -16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
      >
        <span className="brand">Royaumes</span>
        {/* La pastille de la page courante glisse d'un lien à l'autre (layoutId partagé). */}
        {NAV.map((item) => {
          const current = pathname.startsWith(item.href)
          return (
            <Link key={item.href} href={item.href} aria-current={current ? 'page' : undefined}>
              {current && (
                <motion.span layoutId="nav-pill" className="nav-pill" transition={SPRING} />
              )}
              <span className="nav-label">
                <Entity kind={item.kind} /> {item.label}
              </span>
            </Link>
          )
        })}
        <span className="player">
          <span className="avatar" aria-hidden="true">
            {userName.trim().charAt(0).toUpperCase() || '?'}
          </span>
          {userName}
        </span>
        <Link href="/account" aria-current={pathname === '/account' ? 'page' : undefined}>
          {pathname === '/account' && (
            <motion.span layoutId="nav-pill" className="nav-pill" transition={SPRING} />
          )}
          <span className="nav-label">Mes données</span>
        </Link>
        <button className="link" type="button" onClick={signOut}>
          Déconnexion
        </button>
      </motion.nav>
      {children}
    </MotionProvider>
  )
}
