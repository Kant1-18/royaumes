'use client'
import { type KeyboardEvent, type ReactNode, useEffect, useId, useState } from 'react'
import { Icon } from './icons'
import { motion, SPRING } from './motion'

export interface TabItem<K extends string> {
  key: K
  label: string
  icon: string
  /** Petite pastille à côté du libellé : un nombre, un état. */
  badge?: ReactNode
}

/**
 * Onglet choisi, retenu dans l'adresse (#caserne) : un lien peut ouvrir un onglet, et le
 * bouton Précédent du navigateur y revient.
 */
export function useHashTab<K extends string>(keys: readonly K[], fallback: K) {
  const [tab, setTab] = useState<K>(fallback)
  useEffect(() => {
    const read = () => {
      const hash = window.location.hash.slice(1) as K
      setTab(keys.includes(hash) ? hash : fallback)
    }
    read()
    window.addEventListener('hashchange', read)
    return () => window.removeEventListener('hashchange', read)
  }, [keys, fallback])
  const choose = (key: K) => {
    setTab(key)
    window.history.replaceState(null, '', `#${key}`)
  }
  return [tab, choose] as const
}

/**
 * Barre d'onglets accessible : les flèches passent d'un onglet à l'autre, et chaque onglet
 * désigne le panneau qu'il commande. Elle défile horizontalement sur un petit écran.
 */
export function Tabs<K extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: TabItem<K>[]
  value: K
  onChange: (key: K) => void
  label: string
}) {
  const id = useId()
  function onKeyDown(e: KeyboardEvent) {
    const index = items.findIndex((item) => item.key === value)
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = items[(index + step + items.length) % items.length]
    if (next) {
      onChange(next.key)
      document.getElementById(`${id}-${next.key}`)?.focus()
    }
  }
  return (
    <div className="tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {items.map((item) => {
        const active = item.key === value
        return (
          <button
            key={item.key}
            id={`${id}-${item.key}`}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            className="tab"
            onClick={() => onChange(item.key)}
          >
            {active && (
              <motion.span layoutId={`${id}-pill`} className="tab-pill" transition={SPRING} />
            )}
            <span className="tab-label">
              <Icon name={item.icon} />
              {item.label}
              {item.badge !== undefined && <span className="tab-badge">{item.badge}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}
