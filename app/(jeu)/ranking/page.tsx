import { headers } from 'next/headers'
import { currentSeat } from '@/bootstrap/server'
import { RankingScreen } from '@/modules/ranking/ui'

/** Page du Classement. Le joueur connecté y est mis en évidence. */
export default async function RankingPage() {
  const incoming = await headers()
  const seat = await currentSeat(incoming)
  return <RankingScreen userId={seat} />
}
