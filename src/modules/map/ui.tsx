'use client'
import { hc } from 'hono/client'
import { useCallback, useEffect, useState } from 'react'
import type { MapApi } from './api'
import { PRESENCE_HEARTBEAT_MS, type WorldMap } from './contracts'

/** Client HTTP typé, déduit de la sous-application Hono du module. */
const client = hc<MapApi>('/api/map')

/** Intervalle entre deux relectures de la carte. */
const REFRESH_MS = 15_000

/**
 * Signal de présence : tant qu'une page du jeu est ouverte, le joueur est connecté et son
 * village apparaît sur la carte des autres joueurs. Le composant n'affiche rien.
 */
export function PresenceBeacon() {
  useEffect(() => {
    const beat = () => {
      if (document.visibilityState === 'visible') client.presence.$post().catch(() => {})
    }
    beat()
    const timer = setInterval(beat, PRESENCE_HEARTBEAT_MS)
    document.addEventListener('visibilitychange', beat)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', beat)
    }
  }, [])
  return null
}

/**
 * Carte du royaume, relue régulièrement : c'est la lecture offerte aux écrans des autres
 * modules, comme celui de la guerre du Village.
 */
export function useWorldMap() {
  const [map, setMap] = useState<WorldMap | undefined>(undefined)

  const refresh = useCallback(async () => {
    const res = await client.index.$get()
    if (res.ok) setMap(await res.json())
  }, [])

  useEffect(() => {
    refresh()
    const timer = setInterval(refresh, REFRESH_MS)
    return () => clearInterval(timer)
  }, [refresh])

  return { map, refresh }
}
