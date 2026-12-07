'use client'
import {
  animate,
  MotionConfig,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from 'motion/react'
import { type ReactNode, useEffect, useRef } from 'react'

/**
 * Briques d'animation partagées par tous les écrans, construites sur Motion.
 * Elles ne portent aucune règle du jeu : elles ne font qu'animer ce qu'on leur donne.
 */

/** Courbe et ressort communs, pour que toutes les animations partagent la même « signature ». */
export const EASE_OUT = [0.22, 1, 0.36, 1] as const
export const SPRING = { type: 'spring', stiffness: 380, damping: 30, mass: 0.8 } as const

/** Fournit la configuration de Motion : les préférences d'accessibilité du système sont suivies. */
export function MotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>
}

/** Apparition d'un écran entier : fondu et léger glissement vers le haut. */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.55, ease: EASE_OUT }}
    >
      {children}
    </motion.div>
  )
}

/** Variantes d'une liste dont les éléments apparaissent les uns après les autres. */
export const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06, delayChildren: 0.05 } },
}
export const rise = {
  hidden: { opacity: 0, y: 16, scale: 0.98 },
  show: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.5, ease: EASE_OUT } },
}

/** Section qui apparaît en glissant lorsqu'elle est montée, avec un délai facultatif. */
export function Reveal({
  children,
  delay = 0,
  className,
  as = 'section',
  label,
}: {
  children: ReactNode
  delay?: number
  className?: string
  as?: 'section' | 'div'
  label?: string
}) {
  const Tag = as === 'section' ? motion.section : motion.div
  return (
    <Tag
      className={className}
      aria-label={label}
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay, ease: EASE_OUT }}
    >
      {children}
    </Tag>
  )
}

/**
 * Nombre qui glisse vers sa nouvelle valeur au lieu de sauter.
 * Les petites variations (production continue) sont suivies sans délai, les grandes
 * (une dépense, un butin) sont animées.
 */
export function AnimatedNumber({
  value,
  format = Math.floor,
}: {
  value: number
  format?: (n: number) => number | string
}) {
  const reduced = useReducedMotion()
  const motionValue = useMotionValue(value)
  const text = useTransform(motionValue, (n) => String(format(n)))
  const previous = useRef(value)

  useEffect(() => {
    const delta = Math.abs(value - previous.current)
    previous.current = value
    if (reduced || delta < 5) {
      motionValue.set(value)
      return
    }
    const controls = animate(motionValue, value, { duration: 0.9, ease: EASE_OUT })
    return () => controls.stop()
  }, [value, motionValue, reduced])

  return <motion.span>{text}</motion.span>
}

/**
 * Barre de points de vie : le remplissage suit les points de vie avec un ressort,
 * et une « traîne » claire montre, un instant, les points perdus.
 */
export function HealthBar({ hp, max, label }: { hp: number; max: number; label: string }) {
  const ratio = max > 0 ? Math.max(0, Math.min(1, hp / max)) : 0
  return (
    <div className="hp" data-low={ratio < 0.35}>
      <meter className="sr-only" min={0} max={max} value={hp} aria-label={label} />
      <motion.div
        className="hp-ghost"
        initial={false}
        animate={{ width: `${ratio * 100}%` }}
        transition={{ duration: 0.9, delay: 0.35, ease: EASE_OUT }}
      />
      <motion.div
        className="hp-fill"
        initial={false}
        animate={{ width: `${ratio * 100}%` }}
        transition={SPRING}
      />
    </div>
  )
}

/** Anneau de compte à rebours : il se vide à mesure que l'échéance approche. */
export function CountdownRing({
  seconds,
  total,
  title,
}: {
  seconds: number
  total: number
  title?: string
}) {
  const radius = 23
  const circumference = 2 * Math.PI * radius
  const ratio = total > 0 ? Math.max(0, Math.min(1, seconds / total)) : 0
  const urgent = seconds <= 5
  return (
    <div className="ring" data-urgent={urgent} title={title}>
      <svg viewBox="0 0 54 54" aria-hidden="true">
        <circle
          cx="27"
          cy="27"
          r={radius}
          fill="none"
          stroke="rgb(255 255 255 / 0.08)"
          strokeWidth="4"
        />
        <motion.circle
          cx="27"
          cy="27"
          r={radius}
          fill="none"
          stroke={urgent ? 'var(--danger)' : 'var(--accent)'}
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={false}
          animate={{ strokeDashoffset: circumference * (1 - ratio) }}
          transition={{ duration: 0.9, ease: 'linear' }}
        />
      </svg>
      <motion.span
        key={urgent ? seconds : 'calm'}
        className="countdown"
        initial={urgent ? { scale: 1.4 } : false}
        animate={{ scale: 1 }}
      >
        {seconds}
      </motion.span>
    </div>
  )
}

export { AnimatePresence, LayoutGroup, motion } from 'motion/react'
