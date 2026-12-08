import { describe, expect, it } from 'vitest'
import { ACHIEVEMENTS, METRICS, unlockedBy } from './catalog'

describe('Catalogue des succès', () => {
  it('donne un identifiant unique et un compteur connu à chaque succès', () => {
    const ids = ACHIEVEMENTS.map((achievement) => achievement.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const achievement of ACHIEVEMENTS) expect(METRICS).toContain(achievement.metric)
  })

  it('débloque un succès quand son compteur franchit le seuil, une seule fois', () => {
    expect(unlockedBy('upgrades', 9, 10).map((a) => a.id)).toEqual(['builder'])
    expect(unlockedBy('upgrades', 10, 11)).toEqual([])
    expect(unlockedBy('maxLevel', 3, 100).map((a) => a.id)).toEqual(['level-25', 'level-100'])
  })
})
