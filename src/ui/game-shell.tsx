'use client'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { authClient } from '@/platform/auth/client'
import { Entity } from './entity'
import { Icon } from './icons'
import { AnimatePresence, MotionProvider, motion } from './motion'
import { look } from './theme'
import { WorldCoveredContext } from './world'

/**
 * Écrans du jeu, dans l'ordre du dock : la carte d'abord, puis les fenêtres qui s'ouvrent
 * par-dessus. Chaque écran a son raccourci clavier (son rang).
 */
export const GAME_NAV = [
  { href: '/war', kind: 'war', label: 'Carte' },
  { href: '/village', kind: 'village', label: 'Village' },
  { href: '/court', kind: 'court', label: 'Cour' },
  { href: '/diplomacy', kind: 'diplomacy', label: 'Diplomatie' },
  { href: '/forge', kind: 'forge', label: 'Forge' },
  { href: '/market', kind: 'market', label: 'Marché' },
  { href: '/ranking', kind: 'ranking', label: 'Classement' },
  { href: '/achievements', kind: 'achievements', label: 'Succès' },
]

const MAP = '/war'

/** Vrai si la touche frappée vise un champ de saisie, et non le jeu. */
function typing(target: EventTarget | null) {
  const el = target as HTMLElement | null
  if (!el) return false
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName.toUpperCase())
}

/**
 * Cadre du jeu, à la manière d'un jeu sur PC : la carte occupe tout l'écran, l'interface
 * flotte par-dessus (bandeau en haut, dock en bas), et chaque écran s'ouvre dans une fenêtre
 * au-dessus de la carte, qui se referme par Échap ou par sa croix. Sur un téléphone, la
 * fenêtre couvre l'écran entre le bandeau et le dock.
 */
export function GameShell({
  userName,
  isAdmin = false,
  game,
  resources,
  world,
  notice,
  children,
}: {
  userName: string
  isAdmin?: boolean
  game: { name: string; ended: boolean }
  /** Bandeau des ressources. */
  resources: ReactNode
  /** La carte, toujours montée au fond de l'écran. */
  world: ReactNode
  /** Annonce à montrer au-dessus de tout (fin de partie). */
  notice?: ReactNode
  children: ReactNode
}) {
  const pathname = usePathname()
  const router = useRouter()
  const onMap = pathname.startsWith(MAP)
  const covered = !onMap
  const current = GAME_NAV.find((item) => pathname.startsWith(item.href))
  const [menu, setMenu] = useState(false)
  const playerMenu = useRef<HTMLDivElement>(null)

  // Un changement d'écran referme le menu du joueur.
  // biome-ignore lint/correctness/useExhaustiveDependencies: l'écran courant déclenche la fermeture
  useEffect(() => setMenu(false), [pathname])

  // Raccourcis : Échap referme la fenêtre (ou le menu), 1 à 8 ouvrent les écrans du dock.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return
      if (e.key === 'Escape') {
        if (menu) setMenu(false)
        else if (covered) router.push(MAP)
        return
      }
      const index = Number(e.key) - 1
      const target = GAME_NAV[index]
      if (target && !Number.isNaN(index)) router.push(target.href)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [covered, menu, router])

  // Un clic hors du menu du joueur le referme.
  useEffect(() => {
    if (!menu) return
    const onClick = (e: MouseEvent) => {
      if (!playerMenu.current?.contains(e.target as Node)) setMenu(false)
    }
    window.addEventListener('mousedown', onClick)
    return () => window.removeEventListener('mousedown', onClick)
  }, [menu])

  // Les écrans du dock sont préchargés : les ouvrir est immédiat.
  useEffect(() => {
    for (const item of GAME_NAV) router.prefetch(item.href)
  }, [router])

  async function signOut() {
    await authClient.signOut()
    window.location.href = '/login'
  }

  const initial = userName.trim().charAt(0).toUpperCase() || '?'

  return (
    <MotionProvider>
      <WorldCoveredContext.Provider value={covered}>
        <div className="game-frame" data-covered={covered || undefined}>
          <div className="game-world" inert={covered}>
            {world}
          </div>

          <header className="hud-top">
            <div className="hud-brand">
              <Link href="/parties" className="brand" title="Changer de partie">
                Royaumes
              </Link>
              <Link href="/parties" className="game-chip" title="Changer de partie">
                <span className="game-name">{game.name}</span>
                {game.ended && <span className="badge">terminée</span>}
              </Link>
            </div>
            <div className="hud-resources">{resources}</div>
            <div className="player-menu hud-player" ref={playerMenu}>
              <button
                type="button"
                className="player"
                aria-haspopup="menu"
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              >
                <span className="avatar" aria-hidden="true">
                  {initial}
                </span>
                <span className="player-name">{userName}</span>
              </button>
              <AnimatePresence>
                {menu && (
                  <motion.div
                    className="popover"
                    role="menu"
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.15 }}
                  >
                    <Link href="/parties" role="menuitem">
                      Changer de partie
                    </Link>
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
          </header>

          {notice && <div className="hud-notice">{notice}</div>}

          <AnimatePresence>
            {covered && (
              <motion.section
                key="window"
                className="hud-window"
                aria-label={current?.label ?? 'Fenêtre'}
                initial={{ opacity: 0, y: 18, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.985 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="hud-window-bar">
                  <span className="hud-window-title">
                    {current ? <Entity kind={current.kind} showLabel /> : 'Mes données'}
                  </span>
                  <span className="hud-kbd" aria-hidden="true">
                    Échap
                  </span>
                  <Link href={MAP} className="hud-close" aria-label="Fermer et revenir à la carte">
                    <span aria-hidden="true">×</span>
                  </Link>
                </div>
                <div className="hud-window-body">{children}</div>
              </motion.section>
            )}
          </AnimatePresence>

          <nav className="hud-dock" aria-label="Navigation principale">
            {GAME_NAV.map((item, i) => {
              const here = pathname.startsWith(item.href)
              return (
                <Link
                  key={item.href}
                  href={here && item.href !== MAP ? MAP : item.href}
                  aria-current={here ? 'page' : undefined}
                  title={`${item.label} (${i + 1})`}
                  prefetch
                >
                  <Icon name={look(item.kind).icon} />
                  <span className="dock-label">{item.label}</span>
                  <span className="dock-key" aria-hidden="true">
                    {i + 1}
                  </span>
                </Link>
              )
            })}
          </nav>
        </div>
      </WorldCoveredContext.Provider>
    </MotionProvider>
  )
}
