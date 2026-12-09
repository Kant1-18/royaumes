import { describe, expect, it } from 'vitest'
import { MAP_SIZE } from './catalog'
import { decide, homeOf, initialState, replay } from './village'
import { coordinatesOf } from './war'
import {
  chooseHome,
  type Hex,
  hexDistance,
  IMPASSABLE,
  isClaimable,
  isGoodSite,
  terrainOf,
  villageSites,
} from './world'

describe('Emplacement des villages', () => {
  it('ne retient que la terre ferme, loin des bords, entourée de cases à conquérir', () => {
    const sites = villageSites()
    expect(sites.length).toBeGreaterThan(100)
    for (const site of sites) {
      expect(['plains', 'fields', 'forest', 'hills']).toContain(terrainOf(site))
      expect(site.x).toBeGreaterThanOrEqual(3)
      expect(site.y).toBeGreaterThanOrEqual(3)
      expect(site.x).toBeLessThan(MAP_SIZE - 3)
      expect(site.y).toBeLessThan(MAP_SIZE - 3)
    }
    // Une case d'eau ou de montagne n'est jamais un emplacement.
    const water = sites.find((site) => IMPASSABLE.includes(terrainOf(site)))
    expect(water).toBeUndefined()
    expect(isGoodSite({ x: 0, y: 0 })).toBe(false)
  })

  it('écarte les villages les uns des autres, puis resserre quand la carte se remplit', () => {
    const homes: Hex[] = []
    for (let i = 0; i < 60; i++) {
      const home = chooseHome(homes, `joueur-${i}`)
      expect(home).not.toBeNull()
      if (!home) return
      expect(isGoodSite(home)).toBe(true)
      // Jamais deux villages sur la même case.
      expect(homes.some((h) => h.x === home.x && h.y === home.y)).toBe(false)
      // Les premiers villages sont hors de portée d'expédition les uns des autres.
      if (i < 10) {
        for (const other of homes) expect(hexDistance(home, other)).toBeGreaterThanOrEqual(8)
      }
      homes.push(home)
    }
  })

  it('choisit la même case pour la même graine, et une autre pour un autre joueur', () => {
    expect(chooseHome([], 'alice')).toEqual(chooseHome([], 'alice'))
    expect(chooseHome([], 'alice')).not.toEqual(chooseHome([], 'bob'))
  })

  it('offre assez de cases à conquérir autour de chaque village', () => {
    const home = chooseHome([], 'alice') as Hex
    let claimable = 0
    for (let y = home.y - 3; y <= home.y + 3; y++) {
      for (let x = home.x - 4; x <= home.x + 4; x++) {
        const hex = { x, y }
        const d = hexDistance(home, hex)
        if (d > 0 && d <= 3 && isClaimable(hex)) claimable++
      }
    }
    expect(claimable).toBeGreaterThanOrEqual(14)
  })

  it('enregistre la case à la fondation ; un ancien village garde celle de son identifiant', () => {
    const home = { x: 12, y: 20 }
    const decision = decide(initialState, { type: 'FoundVillage', name: 'Valombre', home }, 0)
    expect(decision).toMatchObject({ ok: true, events: [{ data: { home } }] })
    if (!decision.ok) return
    const state = replay(decision.events)
    expect(homeOf(state, 'alice')).toEqual(home)

    const legacy = replay([{ type: 'VillageFounded', data: { name: 'Ancien', at: 0 } }])
    expect(legacy.home).toBeNull()
    expect(homeOf(legacy, 'alice')).toEqual(coordinatesOf('alice'))
  })
})
