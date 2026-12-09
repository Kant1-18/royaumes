import { describe, expect, it } from 'vitest'
import { DEFAULT_STYLE, type VillageStyle } from './catalog'
import { decide, evolve, ratesOf, replay, toView, type VillageEvent } from './village'
import { coordinatesOf } from './war'
import { canEnter, EXPEDITION_RANGE, hexDistance, hexOf, isClaimable, tileIdOf } from './world'

const T0 = Date.UTC(2026, 0, 1)
const founded: VillageEvent = { type: 'VillageFounded', data: { name: 'Valombre', at: T0 } }
const village = replay([founded])

/** Case revendicable la plus proche du village d'alice, et une autre hors de portée. */
const home = coordinatesOf('alice')
function findTile(test: (distance: number) => boolean) {
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const hex = { x, y }
      if (isClaimable(hex) && canEnter(hex, 0) && test(hexDistance(home, hex))) return tileIdOf(hex)
    }
  }
  throw new Error('Aucune case')
}
const near = findTile((d) => d > 0 && d <= 2)
const far = findTile((d) => d > EXPEDITION_RANGE)

describe('Village - apparence', () => {
  it('enregistre une apparence valide, devise rognée', () => {
    const style: VillageStyle = {
      ...DEFAULT_STYLE,
      banner: 'azure',
      emblem: 'wolf',
      motto: '  Toujours  ',
    }
    const decision = decide(village, { type: 'CustomizeVillage', style }, T0)
    expect(decision.ok).toBe(true)
    if (!decision.ok) return
    const view = toView(replay([founded, ...decision.events]), T0)
    expect(view.style).toEqual({ ...style, motto: 'Toujours' })
  })

  it('accepte le rose et le chat', () => {
    const style: VillageStyle = { ...DEFAULT_STYLE, banner: 'pink', roof: 'pink', emblem: 'cat' }
    expect(decide(village, { type: 'CustomizeVillage', style }, T0).ok).toBe(true)
  })

  it('enregistre une couleur secondaire des toits, et refuse une couleur inconnue', () => {
    const style: VillageStyle = { ...DEFAULT_STYLE, roof2: 'purple' }
    const decision = decide(village, { type: 'CustomizeVillage', style }, T0)
    expect(decision.ok).toBe(true)
    if (!decision.ok) return
    expect(toView(replay([founded, ...decision.events]), T0).style.roof2).toBe('purple')
    const wrong = { ...DEFAULT_STYLE, roof2: 'fuchsia' } as unknown as VillageStyle
    expect(decide(village, { type: 'CustomizeVillage', style: wrong }, T0).ok).toBe(false)
  })

  it('refuse une couleur inconnue', () => {
    const style = { ...DEFAULT_STYLE, banner: 'fuchsia' } as unknown as VillageStyle
    expect(decide(village, { type: 'CustomizeVillage', style }, T0)).toEqual({
      ok: false,
      error: { code: 'INVALID_STYLE' },
    })
  })
})

describe('Village - expéditions', () => {
  const armed = { ...village, army: { ...village.army, soldier: 5 } }
  const send = (tileId: string, soldier = 3) =>
    decide(
      armed,
      { type: 'SendExpedition', expeditionId: 'e1', playerId: 'alice', tileId, units: { soldier } },
      T0,
    )

  it('envoie une expédition vers une case proche et retire ses unités', () => {
    const decision = send(near)
    expect(decision.ok).toBe(true)
    if (!decision.ok) return
    const state = decision.events.reduce(evolve, armed)
    expect(decision.events[0]).toMatchObject({ type: 'ExpeditionSent', data: { tileId: near } })
    expect(state.army.soldier).toBe(2)
    expect(toView(state, T0).expeditions).toMatchObject([{ tileId: near }])
  })

  it('refuse une case hors de portée, ou impraticable', () => {
    expect(send(far)).toEqual({
      ok: false,
      error: { code: 'TILE_OUT_OF_RANGE', range: EXPEDITION_RANGE },
    })
    expect(send('99-99')).toEqual({ ok: false, error: { code: 'TILE_NOT_CLAIMABLE' } })
    expect(hexOf('99-99')).toBeNull()
  })

  it('refuse une expédition plus nombreuse que l’armée', () => {
    expect(send(near, 9)).toMatchObject({ ok: false, error: { code: 'NOT_ENOUGH_UNITS' } })
  })
})

describe('Village - cases tenues', () => {
  const update = (seq: number, held: boolean) =>
    ({ type: 'UpdateTile', tileId: near, seq, held, yield: { wood: 6 } }) as const

  it('ajoute le rendement des cases tenues à la production', () => {
    const before = ratesOf(village).wood
    const decision = decide(village, update(1, true), T0)
    if (!decision.ok) throw new Error()
    const state = replay([founded, ...decision.events])
    expect(ratesOf(state).wood).toBe(before + 6)
    expect(toView(state, T0).tiles).toMatchObject([{ tileId: near }])
  })

  it('ignore une annonce plus ancienne que la dernière reçue', () => {
    const first = decide(village, update(2, true), T0)
    if (!first.ok) throw new Error()
    const state = replay([founded, ...first.events])
    expect(decide(state, update(1, false), T0)).toEqual({ ok: true, events: [] })
    const lost = decide(state, update(3, false), T0)
    if (!lost.ok) throw new Error()
    expect(ratesOf(replay([founded, ...first.events, ...lost.events])).wood).toBe(
      ratesOf(village).wood,
    )
  })
})
