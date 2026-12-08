'use client'
import dynamic from 'next/dynamic'

/**
 * Points d'entrée des scènes 3D. Elles sont chargées à la demande, et seulement dans le
 * navigateur : three.js n'alourdit ni le rendu serveur, ni le premier affichage des écrans.
 */
export const VillageScene = dynamic(() => import('./village-scene').then((m) => m.VillageScene), {
  ssr: false,
  loading: () => <div className="stage" aria-hidden="true" />,
})

export const DungeonScene = dynamic(() => import('./dungeon-scene').then((m) => m.DungeonScene), {
  ssr: false,
  loading: () => <div className="stage" data-tone="dungeon" aria-hidden="true" />,
})

export const ForgeScene = dynamic(() => import('./forge-scene').then((m) => m.ForgeScene), {
  ssr: false,
  loading: () => <div className="stage" data-tone="dungeon" aria-hidden="true" />,
})

export const MarketScene = dynamic(() => import('./market-scene').then((m) => m.MarketScene), {
  ssr: false,
  loading: () => <div className="stage" aria-hidden="true" />,
})

export const TavernScene = dynamic(() => import('./tavern-scene').then((m) => m.TavernScene), {
  ssr: false,
  loading: () => <div className="stage" data-tone="dungeon" aria-hidden="true" />,
})

export type { DungeonSceneProps, SceneEffect, SceneFighter } from './dungeon-scene'
export type { ForgeJob, ForgeSceneProps } from './forge-scene'
export type { MarketSceneProps, MarketStall } from './market-scene'
export { patronLook } from './patrons'
export type { TavernPatron, TavernSceneProps } from './tavern-scene'
export type { SceneLook, VillageSceneProps } from './village-scene'
