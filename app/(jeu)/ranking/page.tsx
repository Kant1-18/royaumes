import { headers } from 'next/headers'
import { currentGame, currentSeat } from '@/bootstrap/server'
import { VictoryProgress } from '@/modules/games/ui'
import { RankingScreen } from '@/modules/ranking/ui'

/**
 * Page du Classement : la course aux victoires de la partie, puis le classement, où le
 * joueur connecté est mis en évidence.
 */
export default async function RankingPage() {
  const incoming = await headers()
  const seat = await currentSeat(incoming)
  const game = await currentGame(incoming)
  return (
    <>
      {game && <VictoryProgress gameId={game.id} seatId={game.seatId} />}
      <RankingScreen userId={seat} />
    </>
  )
}
