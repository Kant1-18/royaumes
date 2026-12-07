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

export type { DungeonSceneProps, SceneEffect, SceneFighter } from './dungeon-scene'
export type { VillageSceneProps } from './village-scene'
