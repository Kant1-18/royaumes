import { describe, expect, it } from 'vitest'
import {
  chooseHome,
  type Hex,
  hexDistance,
  hexesWithin,
  seedForSize,
  TERRITORY_SPACINGS,
  villageSites,
} from './world'

describe('Placement d’un nouveau seigneur', () => {
  const seed = seedForSize('normal', 4242)
  const sites = villageSites(seed)

  it('s’écarte de toutes les terres des seigneurs, et non de leur seule capitale', () => {
    const capital = sites[0] as Hex
    // Un vaste territoire, étendu loin de sa capitale.
    const lands = hexesWithin(capital, 9)
    const home = chooseHome([capital, ...lands], 'nouveau', seed, TERRITORY_SPACINGS) as Hex
    expect(home).not.toBeNull()
    const nearest = Math.min(...[capital, ...lands].map((h) => hexDistance(h, home)))
    expect(nearest).toBeGreaterThanOrEqual(TERRITORY_SPACINGS[0])
  })

  it('se rapproche, faute de mieux, quand la carte est pleine', () => {
    const lands = sites.flatMap((s) => hexesWithin(s, 3))
    const home = chooseHome(lands, 'nouveau', seed, TERRITORY_SPACINGS)
    expect(home).not.toBeNull()
  })
})
