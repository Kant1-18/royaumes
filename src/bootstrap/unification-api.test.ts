import { describe, expect, it } from 'vitest'
import type { WorldMap } from '@/modules/map/contracts'
import {
  type Hex,
  hexDistance,
  hexesWithin,
  hexOf,
  isClaimable,
  neighbours,
  REALM_TOPICS,
  type TileUpdateRequest,
  terrainOf,
  tileIdOf,
  type VillageView,
  yieldOf,
} from '@/modules/realm/contracts'
import type { DecisionView, TerritoryMap, UnificationStatus } from '@/modules/territory/contracts'
import { createEventStore, type NewEvent } from '@/platform/event-store/event-store'
import { createTestApi } from './testing'

type TestApi = Awaited<ReturnType<typeof createTestApi>>

// Joueur rival dont le village s'élève près de celui d'Alice (voir territory-api.test.ts).
const NINA = 'rival60'

async function villageOf(api: TestApi, player = 'alice'): Promise<VillageView> {
  return ((await (await api.get('/api/realm/village', player)).json()) as { view: VillageView })
    .view
}

async function unificationOf(api: TestApi, site: string, player = 'alice') {
  const res = await api.get(`/api/territory/unification/${site}`, player)
  return ((await res.json()) as { unification: UnificationStatus }).unification
}

/**
 * Le joueur tient déjà ces cases : leurs flux reçoivent une occupation, et son village
 * l'annonce de chacune, comme après une expédition victorieuse.
 */
async function seize(api: TestApi, playerId: string, name: string, tileIds: string[]) {
  const store = createEventStore(api.db)
  for (const tileId of tileIds) {
    const event = {
      type: 'TileOccupied',
      data: {
        expeditionId: `seed-${tileId}`,
        playerId,
        playerName: name,
        units: { soldier: 1 },
        claimed: true,
        seq: 1,
        at: Date.UTC(2026, 0, 1),
      },
    }
    const update: TileUpdateRequest = {
      playerId,
      tileId,
      seq: 1,
      held: true,
      yield: yieldOf(hexOf(tileId) as { x: number; y: number }),
      world: 0,
    }
    await store.append(
      `tile-${tileId}`,
      0,
      [event as unknown as NewEvent],
      [{ topic: REALM_TOPICS.tileUpdate, payload: update }],
    )
  }
}

/** Distribue la boîte d'envoi jusqu'au bout, comme le battement du serveur. */
async function settle(api: TestApi) {
  for (let i = 0; i < 5; i++) await api.get('/api/territory')
}

/** Fonde un village, bâtit la caserne et entraîne des soldats. */
async function arm(api: TestApi, player: string, name: string, soldiers: number) {
  await api.post('/api/realm/village', { name }, player)
  api.advance(10)
  await api.post('/api/realm/village/upgrade', { building: 'farm' }, player)
  api.advance(10)
  for (const building of ['barracks', 'smelter']) {
    await api.post('/api/realm/village/upgrade', { building }, player)
  }
  api.advance(30)
  await api.post('/api/realm/village/train', { unit: 'soldier', count: soldiers }, player)
  api.advance(10)
}

describe('API de l’unification', () => {
  it('unifie le village puis une colonie, qui devient un bourg attaquable', async () => {
    const api = await createTestApi()
    await arm(api, 'alice', 'Valombre', 3)
    await arm(api, NINA, 'Brumeval', 12)
    const alice = await villageOf(api)
    const home = `${alice.home?.x}-${alice.home?.y}`

    // Le territoire du village : toutes ses cases occupables, puis l'unification.
    const before = await unificationOf(api, home)
    expect(before).toMatchObject({ kind: 'village', range: 6, unified: false, rank: 0 })
    expect(before.missing.length).toBe(before.required)
    const early = await api.post(`/api/territory/unification/${home}`, {})
    expect(early.status).toBe(409)
    await seize(api, 'alice', 'Valombre', before.missing)
    await settle(api)
    const res = await api.post(`/api/territory/unification/${home}`, {})
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ rank: 1 })
    await settle(api)

    expect((await villageOf(api)).rank).toBe(1)
    const map = (await (await api.get('/api/map')).json()) as WorldMap
    expect(map.villages.find((v) => v.playerId === 'alice')?.rank).toBe(1)
    const tiles = ((await (await api.get('/api/territory')).json()) as TerritoryMap).tiles
    const sample = tiles.find((t) => t.tileId === before.missing[0])
    expect(sample).toMatchObject({ ownerId: 'alice', unified: true, garrison: 0 })

    // Une colonie sur une terre unifiée, puis l'unification de son territoire : vicomte.
    api.advance(600)
    const site = before.missing[0] as string
    const founded = await api.post('/api/realm/village/colonies', { tileId: site, name: 'Bourg' })
    expect(founded.status).toBe(201)
    const colony = await unificationOf(api, site)
    expect(colony).toMatchObject({ kind: 'colony', range: 4, villageFirst: false })
    await seize(api, 'alice', 'Valombre', colony.missing)
    await settle(api)
    expect(await (await api.post(`/api/territory/unification/${site}`, {})).json()).toEqual({
      rank: 2,
    })
    await settle(api)
    const view = await villageOf(api)
    expect(view.rank).toBe(2)
    expect(view.colonies).toMatchObject([{ tileId: site, borough: true, wall: { level: 0 } }])
    const after = (await (await api.get('/api/map')).json()) as WorldMap
    expect(after.colonies).toMatchObject([{ tileId: site, borough: true }])

    // Nina pille le bourg : la bataille est livrée chez Alice, au nom du bourg.
    const raid = await api.post(
      '/api/realm/village/raids',
      { targetId: 'alice', units: { soldier: 12 }, site },
      NINA,
    )
    expect(raid.status).toBe(201)
    expect(((await raid.json()) as { view: VillageView }).view.campaigns).toMatchObject([
      { targetId: 'alice', targetName: 'Bourg (Valombre)' },
    ])
    api.advance(600)
    const defender = await villageOf(api)
    expect(defender.reports.some((r) => r.role === 'defense' && r.opponentId === NINA)).toBe(true)
    // Le bourg reste au joueur, avec son titre.
    expect(defender.rank).toBe(2)
    expect(defender.colonies[0]?.borough).toBe(true)
  })

  it('conquiert un bourg gardé : il passe au vainqueur avec ses terres et son titre', async () => {
    const api = await createTestApi()
    await arm(api, 'alice', 'Valombre', 3)
    await arm(api, NINA, 'Brumeval', 12)
    const alice = await villageOf(api)
    const home = `${alice.home?.x}-${alice.home?.y}`
    const village = await unificationOf(api, home)
    await seize(api, 'alice', 'Valombre', village.missing)
    await settle(api)
    await api.post(`/api/territory/unification/${home}`, {})
    await settle(api)
    api.advance(600)
    const site = village.missing[0] as string
    await api.post('/api/realm/village/colonies', { tileId: site, name: 'Bourg' })
    const colony = await unificationOf(api, site)
    await seize(api, 'alice', 'Valombre', colony.missing)
    await settle(api)
    await api.post(`/api/territory/unification/${site}`, {})
    await settle(api)

    // Alice renforce la garnison du bourg : un soldat marche depuis le village.
    const colonyId = (await villageOf(api)).colonies[0]?.colonyId as string
    const sent = await api.post(`/api/realm/village/colonies/${colonyId}/garrison`, {
      units: { soldier: 1 },
    })
    expect(sent.status).toBe(201)
    expect(((await sent.json()) as { view: VillageView }).view.expeditions).toMatchObject([
      { tileId: site, garrison: true },
    ])
    api.advance(60)
    await settle(api)
    expect((await villageOf(api)).colonies[0]?.garrison).toEqual({ soldier: 1 })

    // Nina conquiert le bourg : seule la garnison le défend.
    const raid = await api.post(
      '/api/realm/village/raids',
      { targetId: 'alice', units: { soldier: 12 }, site, conquest: true },
      NINA,
    )
    expect(raid.status).toBe(201)
    expect(((await raid.json()) as { view: VillageView }).view.campaigns).toMatchObject([
      { site, conquest: true },
    ])
    api.advance(600)
    await settle(api)

    const loser = await villageOf(api)
    expect(loser.colonies).toEqual([])
    expect(loser.rank).toBe(1)
    // L'armée d'Alice n'a pas combattu : seule la garnison est tombée.
    expect(loser.army.soldier).toBe(2)
    const winner = await villageOf(api, NINA)
    expect(winner.rank).toBe(1)
    expect(winner.campaigns).toEqual([])
    const conquered = winner.colonies[0]
    expect(conquered).toMatchObject({ tileId: site, name: 'Bourg', borough: true })
    expect(conquered?.levels.sawmill).toBe(0)
    expect(conquered?.garrison.soldier ?? 0).toBeGreaterThan(0)
    const map = (await (await api.get('/api/map')).json()) as WorldMap
    expect(map.colonies).toMatchObject([{ tileId: site, playerId: NINA, borough: true }])

    // Les terres propres au bourg passent à Nina ; celles du territoire du village restent.
    const tiles = ((await (await api.get('/api/territory')).json()) as TerritoryMap).tiles
    const owner = (tileId: string) => tiles.find((t) => t.tileId === tileId)?.ownerId
    expect(owner(site)).toBe(NINA)
    for (const tileId of colony.missing) expect(owner(tileId)).toBe(NINA)
    const kept = village.missing.find((id) => id !== site) as string
    expect(owner(kept)).toBe('alice')
  })

  it("refuse d'attaquer une simple colonie comme un bourg", async () => {
    const api = await createTestApi()
    await arm(api, 'alice', 'Valombre', 3)
    await arm(api, NINA, 'Brumeval', 4)
    const raid = await api.post(
      '/api/realm/village/raids',
      { targetId: 'alice', units: { soldier: 4 }, site: '1-1' },
      NINA,
    )
    expect(raid.status).toBe(404)
  })
})

describe('Décision « unifier le royaume »', () => {
  it('unifie les terres reliées au village, et pas les terres isolées', async () => {
    const api = await createTestApi()
    await arm(api, 'alice', 'Valombre', 3)
    const alice = await villageOf(api)
    const homeHex = alice.home as Hex
    const home = tileIdOf(homeHex)
    const decisions = async () =>
      ((await (await api.get('/api/territory/decisions')).json()) as { decisions: DecisionView[] })
        .decisions[0]

    // Fermée tant que le territoire du village n'est pas unifié.
    expect(await decisions()).toMatchObject({ id: 'unify-realm', unlocked: false })
    expect((await api.post('/api/territory/decisions/unify-realm', {})).status).toBe(409)

    const before = await unificationOf(api, home)
    await seize(api, 'alice', 'Valombre', before.missing)
    await settle(api)
    await api.post(`/api/territory/unification/${home}`, {})
    await settle(api)

    // Une chaîne de deux terres qui prolonge le territoire unifié, et une terre isolée.
    const land = (hex: Hex) => isClaimable(hex, 0) && terrainOf(hex, 0) !== 'water'
    let chain: Hex[] = []
    for (const edge of hexesWithin(homeHex, 6).filter((h) => hexDistance(homeHex, h) === 6)) {
      const first = neighbours(edge).find((n) => hexDistance(homeHex, n) === 7 && land(n))
      const second = first
        ? neighbours(first).find((n) => hexDistance(homeHex, n) === 8 && land(n))
        : undefined
      if (land(edge) && first && second) {
        chain = [first, second]
        break
      }
    }
    expect(chain).toHaveLength(2)
    const far = hexesWithin(homeHex, 12).find(
      (h) => hexDistance(homeHex, h) >= 11 && land(h) && chain.every((c) => hexDistance(c, h) > 2),
    ) as Hex
    await seize(api, 'alice', 'Valombre', [...chain.map(tileIdOf), tileIdOf(far)])
    await settle(api)

    // Le territoire unifié ne suffit pas : il faut le titre de roi (six unifications).
    expect(await decisions()).toMatchObject({ unlocked: false, title: 'Roi' })
    const refused = await api.post('/api/territory/decisions/unify-realm', {})
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      'TITLE_REQUIRED',
    )
    const store = createEventStore(api.db)
    const stream = 'nobility-alice'
    const titles = [1, 2, 3, 4, 5].map((i) => ({
      type: 'SiteUnified',
      data: {
        unificationId: `titre-${i}`,
        playerId: 'alice',
        site: `0-${i}`,
        kind: 'colony',
        tiles: [],
        rank: i + 1,
        world: 0,
        at: 0,
      },
    }))
    await store.append(stream, (await store.read(stream)).length, titles as unknown as NewEvent[])

    const open = await decisions()
    expect(open?.unlocked).toBe(true)
    expect(open?.tiles.sort()).toEqual(chain.map(tileIdOf).sort())

    expect((await api.post('/api/territory/decisions/unify-realm', {})).status).toBe(200)
    await settle(api)
    const tiles = ((await (await api.get('/api/territory')).json()) as TerritoryMap).tiles
    for (const hex of chain) {
      expect(tiles.find((t) => t.tileId === tileIdOf(hex))).toMatchObject({ unified: true })
    }
    expect(tiles.find((t) => t.tileId === tileIdOf(far))).toMatchObject({ unified: false })
    // Aucun titre de plus : la décision n'est pas une unification de territoire.
    expect((await villageOf(api)).rank).toBe(1)
    expect((await decisions())?.tiles).toEqual([])

    // Une terre unifiée loin du village (comme celle d'un bourg) : les cases tenues qui s'y
    // relient s'unifient aussi, sans lien avec le village.
    const farId = tileIdOf(far)
    const farStream = `tile-${farId}`
    await store.append(farStream, (await store.read(farStream)).length, [
      {
        type: 'TileUnified',
        data: { playerId: 'alice', unificationId: 'loin', dissolved: {}, at: 0 },
      } as unknown as NewEvent,
    ])
    const beside = neighbours(far).find(
      (n) => land(n) && hexDistance(homeHex, n) > 8 && chain.every((c) => hexDistance(c, n) > 1),
    ) as Hex
    await seize(api, 'alice', 'Valombre', [tileIdOf(beside)])
    await settle(api)
    expect((await decisions())?.tiles).toEqual([tileIdOf(beside)])
  })
})

describe('Décision « rappeler les garnisons »', () => {
  it('rend à l’armée les troupes de toutes les cases gardées', async () => {
    const api = await createTestApi()
    await arm(api, 'alice', 'Valombre', 3)
    const alice = await villageOf(api)
    const home = tileIdOf(alice.home as Hex)
    const before = await unificationOf(api, home)
    await seize(api, 'alice', 'Valombre', before.missing)
    await settle(api)
    await api.post(`/api/territory/unification/${home}`, {})
    await settle(api)
    const homeHex = alice.home as Hex
    const out = hexesWithin(homeHex, 9).filter(
      (h) => hexDistance(homeHex, h) === 8 && isClaimable(h, 0) && terrainOf(h, 0) !== 'water',
    )
    const guarded = out.slice(0, 2).map(tileIdOf)
    await seize(api, 'alice', 'Valombre', guarded)
    await settle(api)
    const soldiers = (await villageOf(api)).army.soldier

    expect((await api.post('/api/territory/decisions/recall-garrisons', {})).status).toBe(200)
    await settle(api)
    const tiles = ((await (await api.get('/api/territory')).json()) as TerritoryMap).tiles
    expect(tiles.filter((t) => guarded.includes(t.tileId))).toEqual([])
    // Chaque case rendait un fantassin de garnison.
    expect((await villageOf(api)).army.soldier).toBe(soldiers + guarded.length)
  })
})
