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
  hexOf,
  IMPROVEMENTS,
  improvementError,
  SPECIAL_TEXTS,
  type Stock,
  specialOf,
  terrainOf,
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

/**
 * Territoire de la capitale (règles des ères) : la carte des cases où bâtir, avec leurs
 * aménagements et leurs ressources ; une case choisie montre ce qui s'y fait. Pendant la pose
 * d'un bâtiment unique (caserne, forge), les cases possibles sont mises en avant.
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
  const [focus, setFocus] = useState<string | null>(null)
  const civ = view.civ
  if (!civ || !view.home) return null
  // Totaux par sorte d'aménagement.
  const totals = IMPROVEMENTS.map((building) => {
    const mine = civ.improvements.filter((i) => i.building === building)
    return {
      building,
      count: mine.length,
      output: mine.reduce((sum, i) => sum + i.output, 0),
    }
  }).filter((t) => t.count > 0)
  // Premiers pas : la première scierie et la première carrière sont offertes.
  const firstFree = civ.heldOnly && civ.improvements.length === 0
  const rows = [...civ.improvements].sort(
    (a, b) => a.building.localeCompare(b.building) || b.level - a.level,
  )
  return (
    <section className="panel civ-works" aria-label="Aménagements du territoire">
      <h2>
        <Icon name="map" /> Aménagements
      </h2>
      {firstFree && (
        <p className="badge" data-tone="ok">
          Votre première scierie et votre première carrière sont offertes : choisissez leur case sur
          la carte.
        </p>
      )}
      <p className="muted">
        On bâtit depuis la <Link href="/war">carte</Link> : choisissez une case{' '}
        {civ.heldOnly
          ? 'que vous contrôlez (unifiée, ou gardée par une de vos troupes)'
          : `de votre territoire (${CAPITAL_GROUNDS} cases autour de la capitale, ${BOROUGH_GROUNDS} autour de chaque bourg, et vos terres unifiées)`}
        , puis l’aménagement à y bâtir : ferme, scierie, carrière, bibliothèque, chapelle… autant
        que vous voulez, chacun sur sa case. Le terrain favori, sous lui et autour, en augmente la
        production ; une ressource spéciale sur la case est exploitée.
      </p>
      {totals.length > 0 && (
        <p className="improvement-totals">
          {totals.map((t) => (
            <span key={t.building} className="special-chip">
              <Entity kind={t.building} /> {t.count} ×{' '}
              {t.building === 'library'
                ? 'Savoir'
                : t.building === 'chapel'
                  ? 'Piété'
                  : look(t.building).label}{' '}
              · +
              {t.building === 'chapel'
                ? (t.output * 60).toFixed(1).replace('.', ',')
                : compact(t.output)}
              {t.building === 'chapel' ? '/h' : '/min'}
            </span>
          ))}
        </p>
      )}
      {rows.length > 0 && (
        <ul className="improvement-list">
          {rows.map((i) => (
            <li key={i.tileId} data-open={focus === i.tileId || undefined}>
              <button
                type="button"
                className="improvement-row"
                aria-expanded={focus === i.tileId}
                onClick={() => setFocus(focus === i.tileId ? null : i.tileId)}
              >
                <Entity kind={i.building} showLabel />
                <span className="muted">case {i.tileId}</span>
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
}
