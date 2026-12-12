import type { ReactElement } from 'react'
import { HERALDRY } from './heraldry'

/**
 * Jeu d'icônes propre au jeu, dessiné en SVG sur une grille de 24 × 24, d'un trait commun.
 * Contrairement aux emojis, dont le dessin dépend du système et des polices installées,
 * ces icônes s'affichent à l'identique partout, et prennent la couleur du texte (currentColor).
 *
 * Les tracés sont exportés seuls (IconPaths), pour être placés dans un dessin SVG existant,
 * comme la carte, ou enveloppés dans leur propre élément <svg> (Icon).
 */

/** Aplat discret qui donne du volume aux formes, dans la couleur du trait. */
const tint = { fill: 'currentColor', fillOpacity: 0.22 }

const ICONS = {
  // --- Lieux et navigation ---------------------------------------------------
  castle: (
    <>
      <path d="M4 21V9h3v2h2V9h6v2h2V9h3v12z" {...tint} />
      <path d="M4 21V9h3v2h2V9h6v2h2V9h3v12M2 21h20" />
      <path d="M10 21v-4a2 2 0 0 1 4 0v4M9 9V5l3-2 3 2v4" />
    </>
  ),
  houses: (
    <>
      <path d="M3 21v-8l5-4 5 4v8z" {...tint} />
      <path d="M3 21v-8l5-4 5 4v8M13 13l4-3 4 3v8h-8M2 21h20M7 21v-3h2v3M17 15v1" />
    </>
  ),
  flag: (
    <>
      <path d="M5 4h11l-2 4 2 4H5" {...tint} />
      <path d="M5 21V3M5 4h11l-2 4 2 4H5" />
    </>
  ),
  'white-flag': <path d="M5 21V3M5 4c3-1.5 5 1.5 8 0s4 0 6 0v8c-2 0-3-1.5-6 0s-5-1.5-8 0" />,
  swords: (
    <path d="M4 4l10 10M4 4h3l10 10M4 4v3l10 10M14 14l-1.5 3M17 17l3 3M14 17l3-3M20 4 10 14M20 4h-3l-3 3M20 4v3l-3 3M10 14l-3 0M7 17l-3 3M7 14l3 3" />
  ),
  medal: (
    <>
      <circle cx="12" cy="15" r="5" {...tint} />
      <path d="M8 3l4 7 4-7M6 3h4M14 3h4" />
      <circle cx="12" cy="15" r="5" />
      <path d="M12 12.5l.8 1.7 1.8.2-1.3 1.2.3 1.8-1.6-.9-1.6.9.3-1.8-1.3-1.2 1.8-.2z" />
    </>
  ),
  trophy: (
    <>
      <path d="M7 4h10v5a5 5 0 0 1-10 0z" {...tint} />
      <path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v3M8 21h8M9 21l1-4h4l1 4" />
    </>
  ),
  scales: (
    <path d="M12 3v18M8 21h8M5 6h14M5 6l-3 7a3 3 0 0 0 6 0zM19 6l-3 7a3 3 0 0 0 6 0zM12 3l-1 3h2z" />
  ),
  mug: (
    <>
      <path d="M5 7h10v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z" {...tint} />
      <path d="M5 7h10v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM15 10h2a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-2M5 7a2.5 2.5 0 0 1 2-4 3 3 0 0 1 5 0 2.5 2.5 0 0 1 3 4M9 11v6M12 11v6" />
    </>
  ),
  map: (
    <>
      <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z" {...tint} />
      <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14" />
    </>
  ),
  key: (
    <>
      <circle cx="7.5" cy="12" r="4" {...tint} />
      <circle cx="7.5" cy="12" r="4" />
      <path d="M11.5 12H21M18 12v3M21 12v2.5" />
    </>
  ),
  star: (
    <path
      d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"
      {...tint}
      stroke="currentColor"
    />
  ),
  city: (
    <>
      <path d="M3 21V10l4-2v13M7 21V5l5-2v18M12 21V8h5v13M17 21v-9h4v9" {...tint} />
      <path d="M2 21h20M3 21V10l4-2M7 21V5l5-2v18M12 8h5v13M17 12h4v9M9 8v1M9 12v1M14 12v1M14 16v1" />
    </>
  ),
  compass: (
    <path d="M12 3v2M12 5l-6 16M12 5l6 16M8.5 15h7M5 21h2M17 21h2M12 5a1.5 1.5 0 1 0 0-.01" />
  ),
  pennant: (
    <>
      <path d="M5 4l14 4-14 4" {...tint} />
      <path d="M5 21V3M5 4l14 4-14 4" />
    </>
  ),
  door: (
    <>
      <path d="M6 21V5a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v16" {...tint} />
      <path d="M6 21V5a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v16M3 21h18M15 12v1" />
    </>
  ),
  bag: (
    <>
      <path d="M8 7h8l3 5v5a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4v-5z" {...tint} />
      <path d="M8 7h8l3 5v5a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4v-5zM9 7 7 3h10l-2 4M10 14h4M12 12v4" />
    </>
  ),

  // --- Ressources --------------------------------------------------------------
  wood: (
    <>
      <ellipse cx="17" cy="12" rx="3" ry="5" {...tint} />
      <path d="M17 7H7c-1.7 0-3 2.2-3 5s1.3 5 3 5h10" />
      <ellipse cx="17" cy="12" rx="3" ry="5" />
      <path d="M17 11v2M9 10h4M7 14h5" />
    </>
  ),
  stone: (
    <>
      <path d="M4 17l2-7 5-4 6 1 3 6-2 6H6z" {...tint} />
      <path d="M4 17l2-7 5-4 6 1 3 6-2 6H6zM11 6l1 5-6-1M12 11l8 2M12 11l-2 8" />
    </>
  ),
  coin: (
    <>
      <circle cx="12" cy="12" r="8" {...tint} />
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="5" />
      <path d="M12 9.5v5" />
    </>
  ),
  wheat: (
    <path d="M12 21V8M12 8c-2-1-2-4 0-5 2 1 2 4 0 5zM12 12c-2.5 0-4-2-4-4 2.5 0 4 2 4 4zM12 12c2.5 0 4-2 4-4-2.5 0-4 2-4 4zM12 16c-2.5 0-4-2-4-4 2.5 0 4 2 4 4zM12 16c2.5 0 4-2 4-4-2.5 0-4 2-4 4z" />
  ),
  ingot: (
    <>
      <path d="M3 17l3-7h12l3 7z" {...tint} />
      <path d="M3 17l3-7h12l3 7zM8 7l1-3h6l1 3M7 13h10" />
    </>
  ),

  // --- Bâtiments ---------------------------------------------------------------
  saw: (
    <>
      <path d="M3 14 15 4l5 5L8 19z" {...tint} />
      <path d="M3 14 15 4l5 5L8 19zM5 16l1 1M7 14l1 1M9 12l1 1M11 10l1 1M13 8l1 1M16 4l4-1 1 4-1 2" />
    </>
  ),
  pickaxe: <path d="M14 10 4 20l-1-1L13 9M5 9c3-4 8-6 14-5-1 6-3 11-7 14M11 7l6 6" />,
  minecart: (
    <>
      <path d="M3 9h18l-2 8H5z" {...tint} />
      <path d="M3 9h18l-2 8H5zM7 9l2-4 3 2 3-3 2 5" />
      <circle cx="8" cy="19" r="1.8" />
      <circle cx="16" cy="19" r="1.8" />
    </>
  ),
  anvil: (
    <>
      <path d="M3 7h13c0 3 2 4 5 4-1 2-4 3-8 3l-1 3h3v3H6v-3h3l-1-3c-3 0-5-2-5-7z" {...tint} />
      <path d="M3 7h13c0 3 2 4 5 4-1 2-4 3-8 3l-1 3h3v3H6v-3h3l-1-3c-3 0-5-2-5-7z" />
    </>
  ),
  hammer: (
    <>
      <path d="M13 3h5l2 4-3 1-1-1h-3z" {...tint} />
      <path d="M13 3h5l2 4-3 1-1-1h-3zM14 7 4 17a1.4 1.4 0 0 0 2 2L16 9" />
    </>
  ),
  barn: (
    <>
      <path d="M3 21V10l9-6 9 6v11z" {...tint} />
      <path d="M3 21V10l9-6 9 6v11M2 21h20M8 21v-7h8v7M8 14l8 7M16 14l-8 7M10 9h4" />
    </>
  ),
  flame: (
    <>
      <path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4 3-6 0 2 1 3 2 3 0-3-1-5 1-8z" {...tint} />
      <path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4 3-6 0 2 1 3 2 3 0-3-1-5 1-8zM12 20a2.5 2.5 0 0 1-2.5-2.5c0-2 2.5-3.5 2.5-3.5s2.5 1.5 2.5 3.5A2.5 2.5 0 0 1 12 20z" />
    </>
  ),
  tent: (
    <>
      <path d="M2 20 12 5l10 15z" {...tint} />
      <path d="M2 20 12 5l10 15zM12 5V2l3 1-3 1M12 20l-3-6h6z" />
    </>
  ),
  bricks: (
    <>
      <path d="M3 5h18v15H3z" {...tint} />
      <path d="M3 5h18v15H3zM3 10h18M3 15h18M9 5v5M15 5v5M6 10v5M12 10v5M18 10v5M9 15v5M15 15v5" />
    </>
  ),

  // --- Unités ------------------------------------------------------------------
  helmet: (
    <>
      <path d="M4 15a8 8 0 0 1 16 0v4H4z" {...tint} />
      <path d="M4 15a8 8 0 0 1 16 0v4H4zM12 7V3M4 15h16M10 15v4M14 15v4" />
    </>
  ),
  spear: (
    <>
      <path d="M12 2l3 5-3 2-3-2z" {...tint} />
      <path d="M12 2l3 5-3 2-3-2zM12 9v13M9 12h6" />
    </>
  ),
  bow: <path d="M6 3c8 2 13 7 15 15M6 3l15 15M3 21l10-10M3 21h3M3 21v-3M13 11l2-.5.5-2" />,
  'double-axe': (
    <>
      <path d="M12 6c-4-3-8-2-9 1 3 0 5 2 6 5M12 6c4-3 8-2 9 1-3 0-5 2-6 5" {...tint} />
      <path d="M12 3v19M12 6c-4-3-8-2-9 1 3 0 5 2 6 5h6c1-3 3-5 6-5-1-3-5-4-9-1" />
    </>
  ),
  horse: (
    <>
      <path d="M7 21c0-4 1-6 3-8l-4-1-2-3 5-5 4-1c4 0 7 4 7 9v9z" {...tint} />
      <path d="M7 21c0-4 1-6 3-8l-4-1-2-3 5-5 4-1c4 0 7 4 7 9v9M13 3l1-2M9 8h.01M13 3c2 3 2 6 0 10" />
    </>
  ),
  'tower-shield': (
    <>
      <path d="M5 3h14v10c0 4-3 7-7 8-4-1-7-4-7-8z" {...tint} />
      <path d="M5 3h14v10c0 4-3 7-7 8-4-1-7-4-7-8zM12 3v18M5 10h14" />
    </>
  ),
  shovel: (
    <>
      <path d="M14 14l-4 4c-2 2-5 1-6 0s-2-4 0-6l4-4z" {...tint} />
      <path d="M14 14l-4 4c-2 2-5 1-6 0s-2-4 0-6l4-4zM11 11l8-8M17 3l4 4M8 8l6 6" />
    </>
  ),
  laurel: (
    <>
      <path d="M12 21c-5-1-8-6-8-12M12 21c5-1 8-6 8-12M5 13c2 0 3 1 3 3M4 9c2 0 3 1 3 3M19 13c-2 0-3 1-3 3M20 9c-2 0-3 1-3 3" />
      <path
        d="M12 6l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.4z"
        {...tint}
        stroke="currentColor"
      />
    </>
  ),
  crown: (
    <>
      <path d="M3 8l4 4 5-7 5 7 4-4-2 11H5z" {...tint} />
      <path d="M3 8l4 4 5-7 5 7 4-4-2 11H5zM5 16h14" />
    </>
  ),
  chapel: (
    <>
      <path d="M5 21v-9l7-5 7 5v9z" {...tint} />
      <path d="M5 21v-9l7-5 7 5v9M2 21h20M12 2v5M10 4h4M10 21v-4a2 2 0 0 1 4 0v4" />
    </>
  ),
  cross: <path d="M12 3v18M7 8h10" />,
  fish: (
    <>
      <path d="M3 12c3-5 10-6 15 0-5 6-12 5-15 0z" {...tint} />
      <path d="M3 12c3-5 10-6 15 0-5 6-12 5-15 0zM18 12l3-3v6zM8 11h.01" />
    </>
  ),
  crab: (
    <>
      <path d="M6 14a6 4 0 0 0 12 0 6 4 0 0 0-12 0z" {...tint} />
      <path d="M6 14a6 4 0 0 0 12 0 6 4 0 0 0-12 0zM6 13 3 9l3-3M18 13l3-4-3-3M8 18l-2 3M16 18l2 3M10 10V8M14 10V8" />
    </>
  ),
  pearl: (
    <>
      <circle cx="12" cy="13" r="4" {...tint} />
      <path d="M3 13c2-6 16-6 18 0M3 13c2 6 16 6 18 0" />
      <circle cx="12" cy="13" r="4" />
    </>
  ),
  whale: (
    <>
      <path d="M3 13c0-4 5-6 10-5s6 4 8 2c0 4-3 7-9 7-5 0-9-1-9-4z" {...tint} />
      <path d="M3 13c0-4 5-6 10-5s6 4 8 2c0 4-3 7-9 7-5 0-9-1-9-4zM19 8l2-3M19 8l-1-3M7 12h.01" />
    </>
  ),
  'crowned-helm': (
    <>
      <path d="M5 16a7 7 0 0 1 14 0v5H5z" {...tint} />
      <path d="M5 16a7 7 0 0 1 14 0v5H5zM5 16h14M12 16v5M7 9 6 3l3 3 3-4 3 4 3-3-1 6" />
    </>
  ),

  // --- Donjon et objets ----------------------------------------------------------
  shield: (
    <>
      <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" {...tint} />
      <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM12 8v8M8 12h8" />
    </>
  ),
  sword: <path d="M20 3l-1 4L8 18l-3-3L16 4zM5 15l-2 2 4 4 2-2M6 20l-3 1 1-3M4 13l7 7" />,
  axe: (
    <>
      <path d="M14 3c4 1 7 4 7 8-3-1-5-1-7 1z" {...tint} />
      <path d="M14 3c4 1 7 4 7 8-3-1-5-1-7 1zM16 6 3 20l1 1L17 8" />
    </>
  ),
  wisp: (
    <>
      <circle cx="12" cy="10" r="5" {...tint} />
      <circle cx="12" cy="10" r="5" />
      <path d="M8 15c-1 2-1 4 1 6M12 15v6M16 15c1 2 1 4-1 6M10 9h.01M14 9h.01" />
    </>
  ),
  goblin: (
    <>
      <path d="M7 8a5 5 0 0 1 10 0v5a5 5 0 0 1-10 0z" {...tint} />
      <path d="M7 8a5 5 0 0 1 10 0v5a5 5 0 0 1-10 0zM7 9 2 6l5 6M17 9l5-3-5 6M10 10h.01M14 10h.01M10 14l1 1 1-1 1 1 1-1" />
    </>
  ),
  skull: (
    <>
      <path d="M5 11a7 7 0 0 1 14 0c0 3-1 4-2 5v3H7v-3c-1-1-2-2-2-5z" {...tint} />
      <path d="M5 11a7 7 0 0 1 14 0c0 3-1 4-2 5v3H7v-3c-1-1-2-2-2-5zM10 19v2M14 19v2M12 14l-1 2h2z" />
      <circle cx="9" cy="11" r="1.5" />
      <circle cx="15" cy="11" r="1.5" />
    </>
  ),
  troll: (
    <>
      <path d="M5 10a7 7 0 0 1 14 0v4a7 7 0 0 1-14 0z" {...tint} />
      <path d="M5 10a7 7 0 0 1 14 0v4a7 7 0 0 1-14 0zM7 5 5 2M17 5l2-3M9 10h2M13 10h2M9 16h6M10 16v-2M14 16v-2" />
    </>
  ),

  // --- Terrains ------------------------------------------------------------------
  grass: (
    <path d="M7 18c0-2.5-1-4.5-3-6M7 18c0-3 1-5.5 3-7M17 18c0-2.5 1-4.5 3-6M17 18c0-3-1-5.5-3-7M12 16c0-3 0-5-1-7" />
  ),
  tree: (
    <>
      <path d="M12 2 5 12h3l-4 6h16l-4-6h3z" {...tint} />
      <path d="M12 2 5 12h3l-4 6h16l-4-6h3zM12 18v4" />
    </>
  ),
  hill: (
    <>
      <path d="M2 19c3-6 6-9 9-9s5 3 6 5c1-1 3-1 5 4z" {...tint} />
      <path d="M2 19c3-6 6-9 9-9s5 3 6 5c1-1 3-1 5 4zM8 13l2 2M12 12l1 2" />
    </>
  ),
  nugget: (
    <>
      <path d="M4 15l3-6 6-2 6 3 1 6-5 3H8z" {...tint} />
      <path d="M4 15l3-6 6-2 6 3 1 6-5 3H8zM9 11l3 1M14 14l2-1M17 4l1-2M20 6l2-1M14 4l-1-2" />
    </>
  ),
  ore: (
    <>
      <path d="M3 18l3-8 7-4 7 5 1 7z" {...tint} />
      <path d="M3 18l3-8 7-4 7 5 1 7zM9 12l2 1-1 2-2-1zM14 10l2 1-1 2-2-1zM14 15l2 1-1 2" />
    </>
  ),
  columns: (
    <>
      <path d="M3 8l9-5 9 5z" {...tint} />
      <path d="M3 8l9-5 9 5zM5 8v10M9 8v10M15 8v6M19 8v4M3 21h18M4 18h11M18 16l1 2" />
    </>
  ),
  // Navire de transport : coque et voiles latines.
  ship: (
    <>
      <path d="M3 15h18l-3 5H6z" {...tint} />
      <path d="M3 15h18l-3 5H6zM12 3v12M12 4l6 9h-6zM12 6l-5 7h5" />
    </>
  ),
  // Navire de guerre : voile carrée, pavillon et rames.
  galley: (
    <>
      <path d="M6 5h10v6H6z" {...tint} />
      <path d="M2 14h20l-3 4H5zM11 3v11M6 5h10v6H6zM11 3l4 1-4 1M6 18l-2 3M10 18l-1 3M14 18l1 3M18 18l2 3" />
    </>
  ),
  waves: (
    <path d="M2 8c2-2 3-2 5 0s3 2 5 0 3-2 5 0 3 2 5 0M2 13c2-2 3-2 5 0s3 2 5 0 3-2 5 0 3 2 5 0M2 18c2-2 3-2 5 0s3 2 5 0 3-2 5 0 3 2 5 0" />
  ),
  peak: (
    <>
      <path d="M2 20 9 7l4 6 3-4 6 11z" {...tint} />
      <path d="M2 20 9 7l4 6 3-4 6 11zM7 10.5l2 1.5 2-1" />
    </>
  ),

  // --- Blasons et saisons ------------------------------------------------------------
  lion: (
    <>
      <circle cx="12" cy="12" r="9" {...tint} />
      <path d="M12 3a9 9 0 1 0 .01 0M8 11c0-2 2-4 4-4s4 2 4 4v2c0 3-2 5-4 5s-4-2-4-5zM10 12h.01M14 12h.01M11 15h2l-1 1z" />
    </>
  ),
  eagle: (
    <>
      <path d="M12 6c-3 0-7-2-10-1 2 3 5 6 9 7v6l1 3 1-3v-6c4-1 7-4 9-7-3-1-7 1-10 1z" {...tint} />
      <path d="M12 6c-3 0-7-2-10-1 2 3 5 6 9 7v6l1 3 1-3v-6c4-1 7-4 9-7-3-1-7 1-10 1zM12 6V3l2 1" />
    </>
  ),
  dragon: (
    <>
      <path d="M4 18c3 0 5-2 6-5l-4-2 6-1 2-5 2 4 4 1-3 3c1 3 0 6-3 7-3 0-4-2-4-4" {...tint} />
      <path d="M4 18c3 0 5-2 6-5l-4-2 6-1 2-5 2 4 4 1-3 3c1 3 0 6-3 7-3 0-4-2-4-4M15 8h.01M2 21c2 0 3-1 4-3" />
    </>
  ),
  wolf: (
    <>
      <path d="M5 3l3 5h8l3-5 1 9-8 9-8-9z" {...tint} />
      <path d="M5 3l3 5h8l3-5 1 9-8 9-8-9zM9 12h.01M15 12h.01M12 15v3M10 17l2 1 2-1" />
    </>
  ),
  oak: (
    <>
      <path d="M12 3a5 5 0 0 0-5 4 4 4 0 0 0-1 8h12a4 4 0 0 0-1-8 5 5 0 0 0-5-4z" {...tint} />
      <path d="M12 3a5 5 0 0 0-5 4 4 4 0 0 0-1 8h12a4 4 0 0 0-1-8 5 5 0 0 0-5-4zM12 21v-9M12 15l-3-2M12 14l3-2M9 21h6" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4.5" {...tint} />
      <circle cx="12" cy="12" r="4.5" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" />
    </>
  ),
  moon: (
    <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" {...tint} stroke="currentColor" />
  ),
  cat: (
    <>
      <path d="M5 4l3 4h8l3-4v9a7 7 0 0 1-14 0z" {...tint} />
      <path d="M5 4l3 4h8l3-4v9a7 7 0 0 1-14 0zM9.5 12h.01M14.5 12h.01M11 15l1 1 1-1M3 14h4M3 17l4-1M21 14h-4M21 17l-4-1" />
    </>
  ),
  blossom: (
    <>
      <path
        d="M12 9a3 3 0 1 1 3-3 3 3 0 1 1 1 5 3 3 0 1 1-3 4 3 3 0 1 1-3-4 3 3 0 1 1 2-2z"
        {...tint}
      />
      <path d="M12 3a3 3 0 0 1 3 3 3 3 0 0 1 1 5 3 3 0 0 1-2 5 3 3 0 0 1-4 0 3 3 0 0 1-2-5 3 3 0 0 1 1-5 3 3 0 0 1 3-3z" />
      <circle cx="12" cy="10" r="1.6" />
      <path d="M12 16v6" />
    </>
  ),
  leaf: (
    <>
      <path d="M5 19C5 9 11 4 20 4c0 9-5 15-15 15z" {...tint} />
      <path d="M5 19C5 9 11 4 20 4c0 9-5 15-15 15zM5 19 15 9M3 21l2-2" />
    </>
  ),
  snowflake: (
    <path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 2 3-2M9 20l3-2 3 2M3.5 10.5 6.6 9l.3-3.5M17.1 18.5l.3-3.5 3.1-1.5M3.5 13.5 6.6 15l.3 3.5M17.1 5.5l.3 3.5 3.1 1.5" />
  ),
} satisfies Record<string, ReactElement>

/** Nom d'une icône du jeu : dessinée pour le jeu, ou tirée de game-icons.net (« gi- »). */
export type IconName = keyof typeof ICONS | keyof typeof HERALDRY

/** Vrai si le nom désigne une icône du jeu. */
export const isIconName = (name: string): name is IconName => name in ICONS || name in HERALDRY

/** Épaisseur du trait des icônes dessinées pour le jeu. */
const STROKE = 1.8

/**
 * Tracés d'une icône, dans une grille de 24 × 24, à placer dans un dessin SVG existant.
 * Un nom inconnu donne un losange neutre.
 */
export function IconPaths({ name }: { name: string }) {
  // Une icône de game-icons.net est une silhouette pleine, dessinée sur une grille de 512.
  if (name in HERALDRY) {
    return (
      <svg width={24} height={24} viewBox="0 0 512 512" aria-hidden="true">
        <path fill="currentColor" d={HERALDRY[name as keyof typeof HERALDRY]} />
      </svg>
    )
  }
  return (
    <g
      fill="none"
      stroke="currentColor"
      strokeWidth={STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {name in ICONS ? ICONS[name as keyof typeof ICONS] : <path d="M12 4l8 8-8 8-8-8z" />}
    </g>
  )
}

/** Icône du jeu, à la taille du texte par défaut ; décorative, donc masquée aux lecteurs d'écran. */
export function Icon({
  name,
  size = '1.15em',
  className,
}: {
  name: string
  size?: number | string
  className?: string
}) {
  return (
    <svg
      className={className ? `icon-svg ${className}` : 'icon-svg'}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <IconPaths name={name} />
    </svg>
  )
}
