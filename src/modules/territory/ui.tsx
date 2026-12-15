'use client'
import { hc } from 'hono/client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { qualify } from '@/modules/games/contracts'
import { useChannel } from '@/platform/realtime/use-channel'
import type { TerritoryApi } from './api'
import {
  type DecisionView,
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
export function useTerritory(game?: string) {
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

  // Une rafale d'événements (une unification touche des dizaines de cases) ne provoque
  // qu'une relecture : elle attend un court instant de calme.
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => clearTimeout(pending.current ?? undefined), [])
  const status = useChannel(TERRITORY_CHANNEL, (event) => {
    // Un événement déjà pris en compte par la dernière lecture ne demande rien.
    if (territory && event.position <= territory.position) return
    // Le pas d'une armée ne change rien à relire : sa position se calcule à l'écran.
    if (event.type === 'MarchAdvanced') return
    // Une case d'une autre partie non plus : le canal suit tout le serveur.
    if (
      game &&
      event.stream.startsWith('tile-') &&
      !event.stream.startsWith(`tile-${qualify(game, '')}`)
    ) {
      return
    }
    clearTimeout(pending.current ?? undefined)
    pending.current = setTimeout(refresh, 300)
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
  const [failed, setFailed] = useState(0)
  const refresh = useCallback(async () => {
    if (!site) return setStatus(null)
    try {
      const res = await client.unification[':site'].$get({ param: { site } })
      if (!res.ok) throw new Error(String(res.status))
      setStatus(((await res.json()) as { unification: UnificationStatus }).unification)
      setFailed(0)
    } catch {
      // Une colonie à peine fondée peut ne pas encore figurer sur la carte : on réessaie.
      setFailed((n) => n + 1)
    }
  }, [site])
  // Un autre lieu : l'avancement du précédent ne vaut plus.
  // biome-ignore lint/correctness/useExhaustiveDependencies: remis à zéro à chaque nouveau lieu
  useEffect(() => {
    setStatus(null)
    setFailed(0)
  }, [site])
  // biome-ignore lint/correctness/useExhaustiveDependencies: relu à chaque changement de la carte
  useEffect(() => {
    refresh()
  }, [refresh, position])
  // Nouvel essai après un échec, de plus en plus espacé, cinq fois au plus.
  useEffect(() => {
    if (failed === 0 || failed > 5) return
    const timer = setTimeout(refresh, 1_000 * failed)
    return () => clearTimeout(timer)
  }, [failed, refresh])
  return { status, refresh, loading: status === null && failed <= 5 }
}

/** Unifie le territoire autour d'un lieu ; renvoie le nouveau rang, ou le code de l'erreur. */
export async function unifyTerritory(site: string): Promise<{ rank: number } | { error: string }> {
  const res = await client.unification[':site'].$post({ param: { site } })
  const body = (await res.json()) as { rank: number } | { error: { code: string } }
  return 'rank' in body ? body : { error: body.error.code }
}

/** Décisions du joueur sur son territoire ; relues quand la carte du territoire change. */
export function useDecisions(position: number | undefined) {
  const [decisions, setDecisions] = useState<DecisionView[] | null>(null)
  const refresh = useCallback(async () => {
    const res = await client.decisions.$get()
    if (res.ok) setDecisions(((await res.json()) as { decisions: DecisionView[] }).decisions)
  }, [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: relu à chaque changement de la carte
  useEffect(() => {
    refresh()
  }, [refresh, position])
  return { decisions, refresh }
}

/** Prend une décision du Territoire ; renvoie le code de l'erreur, ou null. */
export async function takeTerritoryDecision(
  id: 'unify-realm' | 'recall-garrisons',
): Promise<string | null> {
  const res =
    id === 'unify-realm'
      ? await client.decisions['unify-realm'].$post()
      : await client.decisions['recall-garrisons'].$post()
  if (res.ok) return null
  const body = (await res.json().catch(() => ({}))) as { error?: { code?: string } }
  return body.error?.code ?? 'ERROR'
}
