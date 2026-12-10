import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { currentUser } from '@/bootstrap/server'
import { AchievementToasts } from '@/modules/achievements/ui'
import { PresenceBeacon } from '@/modules/map/ui'
import { ResourceBar, VillageProvider } from '@/modules/realm/ui'
import { AppShell } from '@/ui/app-shell'

// La mise en page dépend de la session : elle est rendue à chaque requête, jamais à l'avance.
export const dynamic = 'force-dynamic'

/**
 * Mise en page de l'espace de jeu, partagée par toutes les pages du groupe (jeu).
 * Elle vérifie sur le serveur, avant tout rendu, qu'un joueur est connecté,
 * et redirige vers la page de connexion dans le cas contraire.
 */
export default async function GameLayout({ children }: { children: ReactNode }) {
  const user = await currentUser(await headers())
  if (!user) redirect('/login')
  // Sur toutes les pages du jeu : le village du joueur, lu une seule fois, et le bandeau de
  // ses ressources ; le signal de présence, qui place le village sur la carte des autres
  // joueurs, et les notifications de succès.
  return (
    <VillageProvider userId={user.id}>
      <AppShell userName={user.name} isAdmin={user.isAdmin === true} toolbar={<ResourceBar />}>
        {children}
        <PresenceBeacon />
        <AchievementToasts />
      </AppShell>
    </VillageProvider>
  )
}
