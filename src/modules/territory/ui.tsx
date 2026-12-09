'use client'
import { hc } from 'hono/client'
import { useCallback, useEffect, useState } from 'react'
import { useChannel } from '@/platform/realtime/use-channel'
import type { TerritoryApi } from './api'
import {
  TERRITORY_CHANNEL,
  type TerritoryMap,
  type TileDetail,
  type UnificationStatus,
} from './contracts'

/** Client HTTP typé, déduit de la sous-application Hono du module. */
const client = hc<TerritoryApi>('/api/territory')

/** Intervalle entre deux relectures, au cas où le canal temps réel serait interrompu. */
const REFRESH_MS = 20_000

/**
 * Cases tenues sur la carte, tenues à jour en temps réel : chaque occupation, conquête ou
 * rappel publié sur le canal du territoire provoque une relecture.
 */
export function useTerritory() {
  const [territory, setTerritory] = useState<TerritoryMap | undefined>(undefined)

  const refresh = useCallback(async () => {
    const res = await client.index.$get()
    if (res.ok) setTerritory(await res.json())
  }, [])

  useEffect(() => {
    refresh()
    const timer = setInterval(refresh, REFRESH_MS)
    return () => clearInterval(timer)
  }, [refresh])

  const status = useChannel(TERRITORY_CHANNEL, (event) => {
    // Un événement déjà pris en compte par la dernière lecture ne demande rien.
    if (!territory || event.position > territory.position) refresh()
  })

  return { territory, refresh, status }
}

/** Détail d'une case : la composition de la garnison n'est donnée qu'à son propriétaire. */
export async function tileDetail(tileId: string): Promise<TileDetail | null> {
  const res = await client.tiles[':id'].$get({ param: { id: tileId } })
  if (!res.ok) return null
  return ((await res.json()) as { tile: TileDetail | null }).tile
}

/** Rappelle la garnison d'une case : ses unités rentrent au village. */
export async function recallGarrison(tileId: string) {
  const res = await client.tiles[':id'].recall.$post({ param: { id: tileId } })
  return res.ok
}

/** Rappelle une expédition en marche : l'armée fait demi-tour ; vrai si le rappel a eu lieu. */
export async function recallMarch(expeditionId: string) {
  const res = await client.marches[':id'].recall.$post({ param: { id: expeditionId } })
  return res.ok
}

/**
 * Avancement de l'unification du territoire autour d'un lieu du joueur (village ou colonie, par
 * sa case) ; relu quand la carte du territoire change. Null sans lieu, ou pour un autre joueur.
 */
export function useUnification(site: string | null, position: number | undefined) {
  const [status, setStatus] = useState<UnificationStatus | null>(null)
  const refresh = useCallback(async () => {
    if (!site) return setStatus(null)
    const res = await client.unification[':site'].$get({ param: { site } })
    setStatus(
      res.ok ? ((await res.json()) as { unification: UnificationStatus }).unification : null,
    )
  }, [site])
  // biome-ignore lint/correctness/useExhaustiveDependencies: relu à chaque changement de la carte
  useEffect(() => {
    refresh()
  }, [refresh, position])
  return { status, refresh }
}

/** Unifie le territoire autour d'un lieu ; renvoie le nouveau rang, ou le code de l'erreur. */
export async function unifyTerritory(site: string): Promise<{ rank: number } | { error: string }> {
  const res = await client.unification[':site'].$post({ param: { site } })
  const body = (await res.json()) as { rank: number } | { error: { code: string } }
  return 'rank' in body ? body : { error: body.error.code }
}
