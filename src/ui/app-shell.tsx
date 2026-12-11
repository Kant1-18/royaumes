'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { authClient } from '@/platform/auth/client'
import { Entity } from './entity'
import { Icon } from './icons'
import { AnimatePresence, MotionProvider, motion, SPRING } from './motion'
import { look } from './theme'

/** Liens de navigation : chaque module ajouté au jeu y reçoit une entrée. */
export const NAV = [
  { href: '/village', kind: 'village', label: 'Village' },
  { href: '/war', kind: 'war', label: 'Carte' },
  { href: '/diplomacy', kind: 'diplomacy', label: 'Diplomatie' },
  { href: '/court', kind: 'court', label: 'Cour' },
  { href: '/forge', kind: 'forge', label: 'Forge' },
  { href: '/market', kind: 'market', label: 'Marché' },
  { href: '/ranking', kind: 'ranking', label: 'Classement' },
  { href: '/achievements', kind: 'achievements', label: 'Succès' },
]

/**
 * Cadre de l'espace de jeu : un en-tête collé en haut de l'écran, avec la navigation et,
 * dessous, la barre d'outils fournie par la page (le bandeau des ressources). Sur un petit
 * écran, la navigation se replie dans un menu.
 */
export function AppShell({
  userName,
  isAdmin = false,
  game = null,
  toolbar,
  children,
}: {
  userName: string
  /** Administrateur : un lien mène au back-office. */
  isAdmin?: boolean
  /** Partie ouverte ; absente au salon, où la navigation d'une partie n'a pas de sens. */
  game?: { name: string; ended: boolean } | null
  toolbar?: ReactNode
  children: ReactNode
}) {
  const nav = game ? NAV : []
  const pathname = usePathname()
  const [menu, setMenu] = useState<'none' | 'player' | 'drawer'>('none')
  const playerMenu = useRef<HTMLDivElement>(null)
  const current = NAV.find((item) => pathname.startsWith(item.href))

  // Un changement de page referme les menus.
  // biome-ignore lint/correctness/useExhaustiveDependencies: la page courante déclenche la fermeture
  useEffect(() => setMenu('none'), [pathname])

  // Échap, ou un clic hors du menu du joueur, le referme.
  useEffect(() => {
    if (menu === 'none') return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenu('none')
    const onClick = (e: MouseEvent) => {
      if (menu === 'player' && !playerMenu.current?.contains(e.target as Node)) setMenu('none')
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onClick)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onClick)
    }
  }, [menu])

  async function signOut() {
    // La session est supprimée côté serveur, puis la page est entièrement rechargée,
    // afin qu'aucun état de la session précédente ne subsiste dans le navigateur.
    await authClient.signOut()
    window.location.href = '/login'
  }

  const initial = userName.trim().charAt(0).toUpperCase() || '?'

  return (
    <MotionProvider>
      <motion.header
        className="topbar"
        initial={{ opacity: 0, y: -16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
      >
        <nav className="nav" aria-label="Navigation principale">
          <Link href={game ? '/village' : '/parties'} className="brand">
            Royaumes
          </Link>
          <Link href="/parties" className="game-chip" title="Changer de partie">
            <span className="game-name">{game ? game.name : 'Parties'}</span>
            {game?.ended && <span className="badge">terminée</span>}
          </Link>

          {/* Grand écran : tous les liens ; la pastille glisse d'un lien à l'autre. */}
          <div className="nav-links">
            {nav.map((item) => {
              const here = pathname.startsWith(item.href)
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={here ? 'page' : undefined}
                  aria-label={item.label}
                  title={item.label}
                >
                  {here && (
                    <motion.span layoutId="nav-pill" className="nav-pill" transition={SPRING} />
                  )}
                  <span className="nav-label">
                    <Icon name={look(item.kind).icon} />
                    <span className="nav-text">{item.label}</span>
                  </span>
                </Link>
              )
            })}
          </div>

          {/* Petit écran : la page courante, et le bouton du menu. */}
          <span className="nav-current">
            {current ? <Entity kind={current.kind} showLabel /> : 'Mes données'}
          </span>

          <div className="player-menu" ref={playerMenu}>
            <button
              type="button"
              className="player"
              aria-haspopup="menu"
              aria-expanded={menu === 'player'}
              onClick={() => setMenu(menu === 'player' ? 'none' : 'player')}
            >
              <span className="avatar" aria-hidden="true">
                {initial}
              </span>
              <span className="player-name">{userName}</span>
            </button>
            <AnimatePresence>
              {menu === 'player' && (
                <motion.div
                  className="popover"
                  role="menu"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.15 }}
                >
                  <Link href="/account" role="menuitem">
                    Mes données
                  </Link>
                  {isAdmin && (
                    <Link href="/admin" role="menuitem">
                      Administration
                    </Link>
                  )}
                  <button type="button" role="menuitem" className="link" onClick={signOut}>
                    Déconnexion
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <button
            type="button"
            className="menu-toggle"
            aria-label="Menu"
            aria-expanded={menu === 'drawer'}
            onClick={() => setMenu(menu === 'drawer' ? 'none' : 'drawer')}
          >
            <span aria-hidden="true" className="burger" data-open={menu === 'drawer'} />
          </button>
        </nav>
        {toolbar}
      </motion.header>

      {/* Menu de petit écran : la liste complète, en grandes cibles tactiles. */}
      <AnimatePresence>
        {menu === 'drawer' && (
          <>
            <motion.div
              className="drawer-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMenu('none')}
            />
            <motion.nav
              className="drawer"
              aria-label="Menu"
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.2 }}
            >
              <div className="drawer-grid">
                {nav.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={pathname.startsWith(item.href) ? 'page' : undefined}
                  >
                    <Entity kind={item.kind} showLabel />
                  </Link>
                ))}
              </div>
              <div className="drawer-foot">
                <span className="player">
                  <span className="avatar" aria-hidden="true">
                    {initial}
                  </span>
                  {userName}
                </span>
                <Link href="/account">Mes données</Link>
                {isAdmin && <Link href="/admin">Administration</Link>}
                <button type="button" className="link" onClick={signOut}>
                  <Icon name="door" /> Déconnexion
                </button>
              </div>
            </motion.nav>
          </>
        )}
      </AnimatePresence>
      {children}
    </MotionProvider>
  )
}
