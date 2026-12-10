import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { currentUser } from '@/bootstrap/server'
import { AdminScreen } from '@/ui/admin-screen'

/**
 * Back-office, réservé aux administrateurs : pour tout autre joueur, la page n'existe pas.
 * L'API qu'elle appelle vérifie elle aussi le rôle, à chaque requête.
 */
export default async function AdminPage() {
  const user = await currentUser(await headers())
  if (!user?.isAdmin) notFound()
  return <AdminScreen userId={user.id} />
}
