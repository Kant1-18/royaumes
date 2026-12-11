'use client'
import { IconPaths } from '@/ui/icons'
import { look } from '@/ui/theme'
import {
  BUILD_RADIUS,
  type Building,
  type Hex,
  hexesWithin,
  hexOf,
  specialOf,
  terrainOf,
  tileIdOf,
} from './contracts'
import { hexCenter, SPECIAL_ICONS, TERRAIN_COLORS, TERRAIN_ICONS, TERRAIN_LABELS } from './hex-map'

export { SPECIAL_ICONS }

/** Sommets d'une case de rayon 1, centrée sur l'origine. */
const HEX_POINTS = Array.from({ length: 6 }, (_, i) => {
  const angle = (Math.PI / 180) * (60 * i - 30)
  return `${(Math.cos(angle) * 0.97).toFixed(3)},${(Math.sin(angle) * 0.97).toFixed(3)}`
}).join(' ')

/** Icône centrée en (x, y), à la taille donnée. */
function MapIcon({ name, x, y, size }: { name: string; x: number; y: number; size: number }) {
  return (
    <g transform={`translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})`}>
      <IconPaths name={name} />
    </g>
  )
}

/**
 * Carte de la capitale : les cases à BUILD_RADIUS cases du village, leur terrain, et les
 * bâtiments posés dessus. Pendant le choix d'une case, celles où le bâtiment peut être bâti
 * sont mises en avant, avec leur bonus de production ; un clic en choisit une.
 */

export function CapitalMap({
  home,
  seed,
  placements,
  candidates,
  selected,
  onPick,
  radius = BUILD_RADIUS,
  improvements,
  territory,
  focus,
  onSelect,
}: {
  home: Hex
  seed: number
  placements: Partial<Record<Building, string>>
  /** Cases où poser le bâtiment en cours de construction, et leur bonus (une part). */
  candidates?: { tileId: string; bonus: number }[]
  /** Bâtiment mis en avant. */
  selected?: Building | null
  onPick?: (tileId: string) => void
  /** Rayon montré autour de la capitale. */
  radius?: number
  /** Règles des ères : aménagements par case, et cases du territoire (les autres pâlissent). */
  improvements?: Record<string, { building: Building; level: number }>
  territory?: ReadonlySet<string>
  /** Case choisie, et choix d'une case hors construction. */
  focus?: string | null
  onSelect?: (tileId: string) => void
}) {
  const hexes = [home, ...hexesWithin(home, radius)]
  const built = new Map(
    Object.entries(placements).map(([building, tileId]) => [
      tileId as string,
      building as Building,
    ]),
  )
  for (const [tileId, improvement] of Object.entries(improvements ?? {})) {
    built.set(tileId, improvement.building)
  }
  const options = new Map((candidates ?? []).map((c) => [c.tileId, c.bonus]))
  const centers = hexes.map(hexCenter)
  const xs = centers.map((c) => c.x)
  const ys = centers.map((c) => c.y)
  const box = {
    x: Math.min(...xs) - 1.2,
    y: Math.min(...ys) - 1.2,
    w: Math.max(...xs) - Math.min(...xs) + 2.4,
    h: Math.max(...ys) - Math.min(...ys) + 2.4,
  }
  const homeId = tileIdOf(home)
  return (
    <svg
      className="capital-map"
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      role="img"
      aria-label="Carte de la capitale et de ses bâtiments"
    >
      {hexes.map((hex) => {
        const id = tileIdOf(hex)
        const c = hexCenter(hex)
        const terrain = terrainOf(hex, seed)
        const building = built.get(id)
        const level = improvements?.[id]?.level
        const special = specialOf(hex, seed)
        const bonus = options.get(id)
        const placingNow = candidates !== undefined
        const pickable = placingNow ? bonus !== undefined : onSelect !== undefined
        const outside = territory !== undefined && !territory.has(id) && id !== homeId
        const dimmed = (placingNow && bonus === undefined && id !== homeId && !building) || outside
        const choose = () => (placingNow ? onPick?.(id) : onSelect?.(id))
        return (
          // biome-ignore lint/a11y/noStaticElementInteractions: role « button » sur les cases choisissables
          <g
            key={id}
            className="capital-tile"
            data-pickable={pickable}
            data-selected={(building !== undefined && building === selected) || focus === id}
            opacity={dimmed ? 0.45 : 1}
            onClick={pickable ? choose : undefined}
            onKeyDown={
              pickable
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') choose()
                  }
                : undefined
            }
            role={pickable ? 'button' : undefined}
            tabIndex={pickable ? 0 : undefined}
            aria-label={
              pickable
                ? bonus !== undefined
                  ? `Bâtir sur ${TERRAIN_LABELS[terrain]} ${id}, +${Math.round(bonus * 100)} %`
                  : `${TERRAIN_LABELS[terrain]} ${id}`
                : undefined
            }
          >
            <title>
              {`${TERRAIN_LABELS[terrain]} ${id}`}
              {building ? ` · ${look(building).label}` : ''}
            </title>
            <polygon
              points={HEX_POINTS}
              transform={`translate(${c.x} ${c.y})`}
              fill={TERRAIN_COLORS[terrain]}
              stroke={focus === id ? '#ffffff' : bonus !== undefined ? '#fff3c4' : '#00000033'}
              strokeWidth={focus === id ? 0.14 : bonus !== undefined ? 0.09 : 0.04}
            />
            {!building && id !== homeId && (
              <g color="#2b1d10" opacity={0.35}>
                <MapIcon name={TERRAIN_ICONS[terrain]} x={c.x} y={c.y} size={0.9} />
              </g>
            )}
            {id === homeId && (
              <g color="#fff8e0">
                <circle cx={c.x} cy={c.y} r={0.75} fill="#2b1d10" />
                <MapIcon name="castle" x={c.x} y={c.y} size={1} />
              </g>
            )}
            {building && (
              <g color="#fff8e0">
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={0.72}
                  fill="#3a2a14"
                  stroke="#e2a94f"
                  strokeWidth={0.06}
                />
                <MapIcon name={look(building).icon} x={c.x} y={c.y} size={0.95} />
              </g>
            )}
            {level !== undefined && (
              <text x={c.x + 0.55} y={c.y + 0.75} textAnchor="middle" className="capital-level">
                {level}
              </text>
            )}
            {special && (
              <g color="#fff8e0">
                <circle cx={c.x - 0.55} cy={c.y - 0.55} r={0.34} fill="#7a3fb0" />
                <MapIcon name={SPECIAL_ICONS[special]} x={c.x - 0.55} y={c.y - 0.55} size={0.45} />
              </g>
            )}
            {bonus !== undefined && (
              <text x={c.x} y={c.y + 0.25} textAnchor="middle" className="capital-bonus">
                +{Math.round(bonus * 100)} %
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

/** Case d'un bâtiment, telle que la fiche la présente. */
export function placementLabel(tileId: string | undefined, seed: number) {
  const hex = tileId ? hexOf(tileId) : null
  return hex ? `${TERRAIN_LABELS[terrainOf(hex, seed)]} ${tileId}` : null
}
