'use client'
import { hc } from 'hono/client'
import Link from 'next/link'
import { useState } from 'react'
import { Cost, compact } from '@/ui/cost'
import { Entity } from '@/ui/entity'
import { Icon } from '@/ui/icons'
import { look } from '@/ui/theme'
import type { RealmApi } from './api'
import { SPECIAL_ICONS } from './capital-map'
import {
  BOROUGH_GROUNDS,
  BUILDING_ERA,
  type Building,
  buildingBonus,
  CAPITAL_GROUNDS,
  ERA_LEVEL_CAP,
  ERA_NAMES,
  ERAS,
  hexDistance,
  hexOf,
  IMPROVEMENTS,
  improvementError,
  SPECIAL_TEXTS,
  type Stock,
  specialOf,
  terrainOf,
  tileIdOf,
  UNIT_ERA,
  UNIT_SPECIALS,
  UNITS,
  type VillageView,
} from './contracts'
import { TERRAIN_LABELS } from './hex-map'

/** Client HTTP typé, déduit de la sous-application Hono du module. */
const client = hc<RealmApi>('/api/realm')

type Reply = { view: VillageView } | { error: { code: string } }

const canPay = (stock: Stock, cost: Partial<Stock> | null | undefined) =>
  !!cost && Object.entries(cost).every(([r, n]) => stock[r as keyof Stock] >= (n ?? 0))

const eraName = (era: number) => ERA_NAMES[ERAS[era] ?? 'antiquity']

/** Ce que débloque une ère : ses bâtiments et ses unités. */
function unlocksOf(era: number) {
  const buildings = (Object.keys(BUILDING_ERA) as Building[]).filter((b) => BUILDING_ERA[b] === era)
  const units = UNITS.filter((u) => UNIT_ERA[u] === era)
  return { buildings, units }
}

/** Panneau de l'ère : Savoir, passage à l'ère suivante et ce qu'elle débloque. */
export function EraPanel({
  view,
  stock,
  onReply,
}: {
  view: VillageView
  stock: Stock
  onReply: (reply: Reply) => void
}) {
  const civ = view.civ
  const [busy, setBusy] = useState(false)
  if (!civ) return null
  const next = civ.nextEra
  const unlocks = next ? unlocksOf(next.era) : null
  async function advance() {
    setBusy(true)
    const res = await client.village.era.$post()
    setBusy(false)
    onReply((await res.json()) as Reply)
  }
  const ready = next !== null && civ.science >= next.science && canPay(stock, next.cost)
  return (
    <section className="panel era" aria-label="Ère">
      <div className="era-head">
        <span>
          <span className="eyebrow">Ère</span>
          <h2>
            <Icon name="star" /> {eraName(civ.era)}
          </h2>
        </span>
        <span className="muted">
          Bâtiments jusqu’au niveau {civ.levelCap} · Savoir +
          {civ.sciencePerMinute.toFixed(1).replace('.', ',')}/min
          {civ.luxuryBonus > 0 && ` · luxe : +${Math.round(civ.luxuryBonus * 100)} % de production`}
        </span>
      </div>
      {next ? (
        <>
          <div className="era-progress" aria-hidden="true">
            <span style={{ width: `${Math.min(100, (civ.science / next.science) * 100)}%` }} />
          </div>
          <p>
            <b>{eraName(next.era)}</b> · Savoir {compact(Math.floor(civ.science))} /{' '}
            {compact(next.science)}
            {civ.science < next.science && civ.sciencePerMinute > 0 && (
              <span className="muted">
                {' '}
                (encore{' '}
                {Math.ceil((next.science - civ.science) / civ.sciencePerMinute / 60).toString()} h
                environ)
              </span>
            )}
          </p>
          {unlocks && (
            <p className="muted">
              Débloque :{' '}
              {[
                ...unlocks.buildings.map((b) => look(b).label),
                ...unlocks.units.map((u) => look(u).label),
                ...(next.era === 4 ? ['la Merveille'] : []),
              ].join(', ') || 'des niveaux plus hauts'}{' '}
              · niveau maximal {ERA_LEVEL_CAP[next.era]}
            </p>
          )}
          <div className="era-actions">
            <Cost cost={next.cost} stock={stock} />
            <button type="button" disabled={!ready || busy} onClick={advance}>
              Passer à : {eraName(next.era)}
            </button>
          </div>
        </>
      ) : (
        <p>Vous avez atteint la dernière ère.</p>
      )}
      {civ.specials.length > 0 && (
        <p className="muted">
          Ressources exploitées :{' '}
          {civ.specials.map((s) => (
            <span key={s} className="special-chip">
              <Icon name={SPECIAL_ICONS[s]} /> {SPECIAL_TEXTS[s].name}
            </span>
          ))}
        </p>
      )}
    </section>
  )
}

/** Cases occupées : bâtiments posés, aménagements et colonies. */
function occupied(view: VillageView) {
  return new Set([
    ...(Object.values(view.placements) as string[]),
    ...(view.civ?.improvements.map((i) => i.tileId) ?? []),
    ...view.colonies.map((c) => c.tileId),
  ])
}

/**
 * Ce qui se fait sur une case du territoire : voir son terrain et sa ressource, bâtir un
 * aménagement, ou améliorer celui qui s'y trouve. Partagé par le Village et la Carte.
 */
export function TileWorks({
  view,
  stock,
  tileId,
  onReply,
}: {
  view: VillageView
  stock: Stock
  tileId: string
  onReply: (reply: Reply) => void
}) {
  const [busy, setBusy] = useState(false)
  const civ = view.civ
  const hex = hexOf(tileId)
  if (!civ || !hex || !view.home) return null
  const terrain = terrainOf(hex, view.seed)
  const special = specialOf(hex, view.seed)
  const improvement = civ.improvements.find((i) => i.tileId === tileId)
  const territory = new Set(civ.territory)
  const taken = occupied(view)

  async function send(request: Promise<Response>) {
    setBusy(true)
    const res = await request
    setBusy(false)
    onReply((await res.json()) as Reply)
  }

  const home = view.home
  const options = IMPROVEMENTS.filter(
    (b) => improvementError(b, tileId, home, view.seed, taken, territory) === null,
  )
  return (
    <div className="tile-works">
      <p>
        <b>{TERRAIN_LABELS[terrain]}</b> <span className="muted">{tileId}</span>
        {special && (
          <span className="special-chip">
            <Icon name={SPECIAL_ICONS[special]} /> {SPECIAL_TEXTS[special].name} (
            {SPECIAL_TEXTS[special].kind === 'luxury'
              ? 'luxe : +4 % de production, une fois exploitée'
              : SPECIAL_TEXTS[special].kind === 'bounty'
                ? 'marine : +50 % de production au port bâti sur la case'
                : `stratégique : ${UNITS.filter((u) => UNIT_SPECIALS[u] === special)
                    .map((u) => look(u).label.toLowerCase())
                    .join(', ')}`}
            )
          </span>
        )}
      </p>
      {improvement ? (
        <div className="tile-improvement">
          <span>
            <Entity kind={improvement.building} /> {look(improvement.building).label} niv.{' '}
            {improvement.level}
            <span className="muted">
              {' '}
              ·{' '}
              {improvement.active
                ? `+${improvement.output.toFixed(1).replace('.', ',')}/min`
                : 'hors de votre territoire : à l’arrêt'}
            </span>
          </span>
          {improvement.nextCost ? (
            <span className="row">
              <Cost cost={improvement.nextCost} stock={stock} />
              <button
                type="button"
                disabled={busy || !canPay(stock, improvement.nextCost)}
                onClick={() =>
                  send(client.village.improvements[':tileId'].upgrade.$post({ param: { tileId } }))
                }
              >
                Améliorer
              </button>
            </span>
          ) : (
            <span className="muted">Plafond de l’ère atteint.</span>
          )}
        </div>
      ) : !territory.has(tileId) ? (
        <p className="muted">
          {civ.heldOnly
            ? 'Vous ne contrôlez pas cette case : on ne bâtit que sur ses terres unifiées, ou sur une case gardée par une de ses troupes.'
            : `Hors de votre territoire : bâtissez à ${CAPITAL_GROUNDS} cases de la capitale, ou sur vos terres unifiées.`}
        </p>
      ) : options.length === 0 ? (
        <p className="muted">Rien ne se bâtit ici.</p>
      ) : (
        <ul className="build-options">
          {options.map((building) => {
            const cost = civ.buildCosts[building]
            const bonus = buildingBonus(building, hex, view.seed)
            return (
              <li key={building}>
                <span>
                  <Entity kind={building} /> {look(building).label}
                  {bonus > 0 && <span className="muted"> · +{Math.round(bonus * 100)} %</span>}
                </span>
                {cost ? (
                  <span className="row">
                    {Object.keys(cost).length === 0 ? (
                      <span className="badge" data-tone="ok">
                        Offert
                      </span>
                    ) : (
                      <Cost cost={cost} stock={stock} />
                    )}
                    <button
                      type="button"
                      disabled={busy || !canPay(stock, cost)}
                      onClick={() =>
                        send(client.village.improvements.$post({ json: { building, tileId } }))
                      }
                    >
                      Bâtir
                    </button>
                  </span>
                ) : (
                  <span className="muted">{eraName(BUILDING_ERA[building])}</span>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** Lieux du joueur : sa capitale, puis ses colonies et ses bourgs. */
export function sitesOf(view: VillageView) {
  if (!view.home) return []
  return [
    { tileId: tileIdOf(view.home), name: view.name, kind: 'capital' as const, colonyId: null },
    ...view.colonies.map((c) => ({
      tileId: c.tileId,
      name: c.name,
      kind: c.borough ? ('borough' as const) : ('colony' as const),
      colonyId: c.colonyId,
    })),
  ]
}

/** Lieu auquel se rattache une case : le plus proche des lieux du joueur. */
export function siteOfTile(view: VillageView, tileId: string) {
  const hex = hexOf(tileId)
  const sites = sitesOf(view)
  if (!hex || sites.length === 0) return null
  let best = sites[0]
  let distance = Number.POSITIVE_INFINITY
  for (const site of sites) {
    const at = hexOf(site.tileId)
    const d = at ? hexDistance(at, hex) : Number.POSITIVE_INFINITY
    if (d < distance) {
      best = site
      distance = d
    }
  }
  return best?.tileId ?? null
}

/**
 * Bâtiments d'un lieu (règles des ères) : les aménagements qui s'y rattachent, avec leur
 * production ; chacun s'ouvre pour s'améliorer. Le rempart d'un bourg s'améliore ici aussi.
 */
export function SiteWorks({
  view,
  stock,
  site,
  onReply,
}: {
  view: VillageView
  stock: Stock
  site: string
  onReply: (reply: Reply) => void
}) {
  const [focus, setFocus] = useState<string | null>(null)
  // Sortes d'aménagement dépliées ; repliées par défaut.
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const civ = view.civ
  if (!civ) return null
  // Ordre stable (par case) : améliorer un aménagement ne le déplace pas dans la liste.
  const mine = civ.improvements
    .filter((i) => siteOfTile(view, i.tileId) === site)
    .sort((a, b) => a.tileId.localeCompare(b.tileId))
  const groups = IMPROVEMENTS.map((building) => {
    const list = mine.filter((i) => i.building === building)
    return {
      building,
      list,
      levels: list.reduce((sum, i) => sum + i.level, 0),
      output: list.reduce((sum, i) => sum + i.output, 0),
    }
  }).filter((g) => g.list.length > 0)
  const borough = view.colonies.find((c) => c.tileId === site && c.borough)
  const wall = borough?.wall
  const toggle = (building: string) => {
    const next = new Set(open)
    if (next.has(building)) next.delete(building)
    else next.add(building)
    setOpen(next)
  }

  async function upgradeWall(colonyId: string) {
    setBusy(true)
    const res = await client.village.colonies[':colonyId'].upgrade.$post({
      param: { colonyId },
      json: { building: 'wall' },
    })
    setBusy(false)
    onReply((await res.json()) as Reply)
  }

  return (
    <div className="site-works">
      {groups.length === 0 && (
        <p className="muted">Aucun aménagement autour de ce lieu pour le moment.</p>
      )}
      {borough && wall && (
        <div className="tile-improvement">
          <span>
            <Entity kind="wall" /> Rempart niv. {wall.level}
            <span className="muted"> · plafond {wall.cap}</span>
          </span>
          {wall.nextCost ? (
            <span className="row">
              <Cost cost={wall.nextCost} stock={stock} />
              <button
                type="button"
                disabled={busy || !canPay(stock, wall.nextCost)}
                onClick={() => upgradeWall(borough.colonyId)}
              >
                Améliorer
              </button>
            </span>
          ) : (
            <span className="muted">Améliorez d’abord le rempart de la capitale.</span>
          )}
        </div>
      )}
      {groups.map((g) => {
        const expanded = open.has(g.building)
        return (
          <section key={g.building} className="improvement-group" data-open={expanded || undefined}>
            <button
              type="button"
              className="improvement-group-head"
              aria-expanded={expanded}
              onClick={() => toggle(g.building)}
            >
              <span aria-hidden="true" className="chevron">
                {expanded ? '▾' : '▸'}
              </span>
              <Entity kind={g.building} showLabel />
              <span className="muted">
                × {g.list.length} · {g.levels} niveau{g.levels > 1 ? 'x' : ''}
              </span>
              <span className="improvement-output">
                +
                {g.building === 'chapel'
                  ? `${(g.output * 60).toFixed(1).replace('.', ',')}/h`
                  : `${compact(g.output)}/min`}
                {g.building === 'library' ? ' Savoir' : g.building === 'chapel' ? ' piété' : ''}
              </span>
            </button>
            {expanded && (
              <ul className="improvement-list">
                {g.list.map((i) => (
                  <li key={i.tileId} data-open={focus === i.tileId || undefined}>
                    <button
                      type="button"
                      className="improvement-row"
                      aria-expanded={focus === i.tileId}
                      onClick={() => setFocus(focus === i.tileId ? null : i.tileId)}
                    >
                      <span className="muted">Case {i.tileId}</span>
                      <span>niv. {i.level}</span>
                      {!i.active && <span className="badge">hors territoire</span>}
                    </button>
                    {focus === i.tileId && (
                      <TileWorks view={view} stock={stock} tileId={i.tileId} onReply={onReply} />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )
      })}
    </div>
  )
}

/**
 * Aménagements du territoire (règles des ères), lieu par lieu : la capitale, puis chaque
 * colonie et chaque bourg, sans carte ; on bâtit depuis la Carte.
 */
export function CivTerritory({
  view,
  stock,
  onReply,
}: {
  view: VillageView
  stock: Stock
  onReply: (reply: Reply) => void
}) {
  const sites = sitesOf(view)
  const [chosen, setChosen] = useState<string | null>(null)
  const civ = view.civ
  if (!civ || !view.home || sites.length === 0) return null
  const site = sites.find((s) => s.tileId === chosen) ?? sites[0]
  if (!site) return null
  // Premiers pas : la première scierie et la première carrière sont offertes.
  const firstFree = civ.heldOnly && civ.improvements.length === 0
  return (
    <section className="panel civ-works" aria-label="Bâtiments par lieu">
      <h2>
        <Icon name="map" /> Bâtiments par lieu
      </h2>
      {sites.length > 1 && (
        <fieldset className="centre-picker" aria-label="Lieu">
          {sites.map((s) => (
            <button
              key={s.tileId}
              type="button"
              className={s.tileId === site.tileId ? undefined : 'ghost'}
              aria-pressed={s.tileId === site.tileId}
              onClick={() => setChosen(s.tileId)}
            >
              <Icon name={s.kind === 'capital' ? 'castle' : 'houses'} /> {s.name}
              {s.kind === 'borough' && <span className="muted"> · bourg</span>}
            </button>
          ))}
        </fieldset>
      )}
      {firstFree && (
        <p className="badge" data-tone="ok">
          Votre première scierie et votre première carrière sont offertes : choisissez leur case sur
          la carte.
        </p>
      )}
      <SiteWorks view={view} stock={stock} site={site.tileId} onReply={onReply} />
      <p className="muted">
        On bâtit depuis la <Link href="/war">carte</Link> : choisissez une case{' '}
        {civ.heldOnly
          ? 'que vous contrôlez (unifiée, ou gardée par une de vos troupes)'
          : `de votre territoire (${CAPITAL_GROUNDS} cases autour de la capitale, ${BOROUGH_GROUNDS} autour de chaque bourg, et vos terres unifiées)`}
        , ou cliquez sur l’un de vos lieux. Chaque aménagement se rattache au lieu le plus proche.
      </p>
    </section>
  )
}
