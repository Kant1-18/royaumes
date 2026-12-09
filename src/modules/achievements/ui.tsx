'use client'
import { hc } from 'hono/client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { type ChannelEvent, useChannel } from '@/platform/realtime/use-channel'
import { Entity } from '@/ui/entity'
import { Icon } from '@/ui/icons'
import { AnimatePresence, motion, rise, SPRING, stagger } from '@/ui/motion'
import type { AchievementsApi } from './api'
import { ACHIEVEMENTS_CHANNEL, type AchievementList, type AchievementView } from './contracts'

/** Client HTTP typé, déduit de la sous-application Hono du module. */
const client = hc<AchievementsApi>('/api/achievements')

/** Délai entre deux relectures, et nombre maximal de relectures, comme pour le Classement. */
const RETRY_MS = 1_000
const MAX_READS = 10

/** Durée d'affichage d'une notification de succès. */
const TOAST_MS = 6_000

/**
 * Succès du joueur, relus à chaque événement annoncé par le canal des succès, jusqu'à ce que
 * la projection ait atteint la position de l'événement.
 */
function useAchievements() {
  const [list, setList] = useState<AchievementList | undefined>(undefined)

  const refresh = useCallback(async () => {
    const res = await client.index.$get()
    if (!res.ok) return 0
    const body = await res.json()
    setList(body)
    return body.position
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const wanted = useRef(0)
  const following = useRef(false)
  const follow = useCallback(
    async (event: ChannelEvent) => {
      wanted.current = Math.max(wanted.current, event.position)
      if (following.current) return
      following.current = true
      try {
        for (let read = 0; read < MAX_READS; read++) {
          if ((await refresh()) >= wanted.current) return
          await new Promise((resolve) => setTimeout(resolve, RETRY_MS))
        }
      } finally {
        following.current = false
      }
    },
    [refresh],
  )
  useChannel(ACHIEVEMENTS_CHANNEL, follow)

  return list
}

/** Date d'un déblocage, au format local. */
const dateOf = (at: number) =>
  new Date(at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })

/** Écran des Succès : tous les succès du jeu, débloqués ou en cours. */
export function AchievementsScreen() {
  const list = useAchievements()
  const achievements = list?.achievements ?? []
  const done = achievements.filter((achievement) => achievement.unlockedAt !== null).length

  return (
    <>
      <div className="screen-head">
        <div>
          <span className="eyebrow">Hauts faits du royaume</span>
          <h1>
            <Entity kind="achievements" /> Succès
          </h1>
        </div>
        {list && (
          <span className="badge" data-tone={done === achievements.length ? 'ok' : undefined}>
            {done} / {achievements.length} débloqués
          </span>
        )}
      </div>

      {list && (
        <>
          <div className="achievement-total" aria-hidden="true">
            <motion.span
              initial={{ scaleX: 0 }}
              animate={{ scaleX: achievements.length ? done / achievements.length : 0 }}
              transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>
          <motion.ul className="achievements" variants={stagger} initial="hidden" animate="show">
            {achievements.map((achievement) => (
              <AchievementCard key={achievement.id} achievement={achievement} />
            ))}
          </motion.ul>
        </>
      )}
    </>
  )
}

function AchievementCard({ achievement }: { achievement: AchievementView }) {
  const unlocked = achievement.unlockedAt !== null
  return (
    <motion.li
      className="achievement panel"
      data-unlocked={unlocked}
      variants={rise}
      whileHover={{ y: -4 }}
    >
      <span className="achievement-glyph" aria-hidden="true">
        <Icon name={achievement.glyph} />
      </span>
      <div>
        <h3>{achievement.label}</h3>
        <p className="muted">{achievement.description}</p>
        {unlocked && achievement.unlockedAt !== null ? (
          <span className="badge" data-tone="ok">
            Débloqué le {dateOf(achievement.unlockedAt)}
          </span>
        ) : (
          <div className="achievement-progress">
            <span className="track-bar">
              <motion.span
                initial={{ scaleX: 0 }}
                animate={{ scaleX: achievement.progress / achievement.threshold }}
                transition={SPRING}
              />
            </span>
            <span className="muted">
              {achievement.progress} / {achievement.threshold}
            </span>
            <meter
              className="sr-only"
              min={0}
              max={achievement.threshold}
              value={achievement.progress}
            >
              {achievement.progress} sur {achievement.threshold}
            </meter>
          </div>
        )}
      </div>
    </motion.li>
  )
}

/**
 * Notifications de succès, affichées sur toutes les pages du jeu : un succès débloqué
 * pendant la visite apparaît quelques secondes en bas de l'écran.
 */
export function AchievementToasts() {
  const list = useAchievements()
  const known = useRef<Set<string> | null>(null)
  const [toasts, setToasts] = useState<AchievementView[]>([])

  useEffect(() => {
    if (!list) return
    const unlocked = list.achievements.filter((achievement) => achievement.unlockedAt !== null)
    // La première lecture sert de référence : les succès déjà débloqués ne sont pas annoncés.
    if (known.current === null) {
      known.current = new Set(unlocked.map((achievement) => achievement.id))
      return
    }
    const fresh = unlocked.filter((achievement) => !known.current?.has(achievement.id))
    if (fresh.length === 0) return
    for (const achievement of fresh) known.current.add(achievement.id)
    setToasts((current) => [...current, ...fresh])
    const ids = new Set(fresh.map((achievement) => achievement.id))
    setTimeout(() => setToasts((current) => current.filter((t) => !ids.has(t.id))), TOAST_MS)
  }, [list])

  return (
    <div className="toasts" aria-live="polite">
      <AnimatePresence>
        {toasts.map((achievement) => (
          <motion.div
            key={achievement.id}
            className="toast"
            role="status"
            initial={{ opacity: 0, y: 30, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.95 }}
            transition={SPRING}
          >
            <span className="achievement-glyph" aria-hidden="true">
              <Icon name={achievement.glyph} />
            </span>
            <span>
              <span className="eyebrow">Succès débloqué</span>
              <strong>{achievement.label}</strong>
            </span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
