'use client'
import { createContext, useContext } from 'react'

/**
 * Le monde (la carte, au fond de l'écran) est-il couvert par une fenêtre ? La carte ralentit
 * alors ses animations, qui ne se voient plus : la batterie d'un téléphone s'en ressent.
 */
export const WorldCoveredContext = createContext(false)

export const useWorldCovered = () => useContext(WorldCoveredContext)
