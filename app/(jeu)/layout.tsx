import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { currentGame, currentUser } from '@/bootstrap/server'
import { AchievementToasts } from '@/modules/achievements/ui'
import { GameEndWatcher, GameOver } from '@/modules/games/ui'
import { PresenceBeacon } from '@/modules/map/ui'
import { ResourceBar, VillageProvider, WarScreen } from '@/modules/realm/ui'
import { GameShell } from '@/ui/game-shell'

// La mise en page dépend de la session : elle est rendue à chaque requête, jamais à l'avance.
export const dynamic = 'force-dynamic'

/**
 * Mise en page de l'espace de jeu, partagée par toutes les pages du groupe (jeu).
 * Elle vérifie sur le serveur, avant tout rendu, qu'un joueur est connecté,
 * et redirige vers la page de connexion dans le cas contraire.
 */
export default async function GameLayout({ children }: { children: ReactNode }) {
  const incoming = await headers()
  const user = await currentUser(incoming)
  if (!user) redirect('/login')
  // La partie ouverte par le joueur (cookie) ; sans partie, retour au salon.
  const current = await currentGame(incoming)
  if (!current) redirect('/parties')
  // Sur toutes les pages du jeu : le village du joueur, lu une seule fois ; la carte, au fond
  // de l'écran, sous les fenêtres des autres écrans ; le bandeau des ressources ; le signal de
  // présence, qui place le village sur la carte des autres joueurs, et les succès.
  return (
    <VillageProvider userId={current.seatId}>
      <GameShell
        userName={user.name}
        isAdmin={user.isAdmin === true}
        game={current}
        resources={<ResourceBar />}
        world={<WarScreen userId={current.seatId} />}
        notice={current.ended ? <GameOver outcome={current.outcome} /> : undefined}
      >
        {children}
      </GameShell>
      <GameEndWatcher gameId={current.id} />
      <PresenceBeacon />
      <AchievementToasts />
    </VillageProvider>
  )
}
