import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { currentUser } from '@/bootstrap/server'
import { AppShell } from '@/ui/app-shell'

// La mise en page dépend de la session : elle est rendue à chaque requête.
export const dynamic = 'force-dynamic'

/** Mise en page du salon : le cadre du jeu, sans la navigation d'une partie. */
export default async function LobbyLayout({ children }: { children: ReactNode }) {
  const user = await currentUser(await headers())
  if (!user) redirect('/login')
  return (
    <AppShell userName={user.name} isAdmin={user.isAdmin === true}>
      {children}
    </AppShell>
  )
}
