'use client'
import { Canvas } from '@react-three/fiber'
import { createContext, type ReactNode, Suspense, useEffect, useRef, useState } from 'react'
import { ACESFilmicToneMapping, SRGBColorSpace } from 'three'

/**
 * Calque HTML posé sur le canevas, dans lequel les scènes placent leurs étiquettes.
 * React Three Fiber transmet ce contexte aux composants de la scène.
 */
export const LabelLayer = createContext<{ current: HTMLDivElement | null }>({ current: null })

/** Vrai si le navigateur sait créer un contexte WebGL. */
function supportsWebGL() {
  try {
    const canvas = document.createElement('canvas')
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'))
  } catch {
    return false
  }
}

/**
 * Cadre d'une scène 3D. La scène est purement décorative et complémentaire : toutes les
 * actions restent disponibles dans l'interface 2D, qui est la seule lue par les lecteurs
 * d'écran. Sans WebGL, le cadre affiche un simple dégradé.
 */
export function Stage({
  children,
  camera,
  tone = 'sky',
  overlay,
  top,
  className,
  label,
}: {
  children: ReactNode
  camera: { position: [number, number, number]; fov?: number }
  tone?: 'sky' | 'dungeon'
  overlay?: ReactNode
  top?: ReactNode
  className?: string
  label: string
}) {
  // undefined : pas encore déterminé (rendu serveur) ; le canevas n'est créé que dans le navigateur.
  const [webgl, setWebgl] = useState<boolean | undefined>(undefined)
  useEffect(() => setWebgl(supportsWebGL()), [])
  const labels = useRef<HTMLDivElement>(null)

  return (
    <div className={['stage', className].filter(Boolean).join(' ')} data-tone={tone}>
      {webgl && (
        <Canvas
          aria-label={label}
          role="img"
          shadows
          dpr={[1, 2]}
          camera={{ position: camera.position, fov: camera.fov ?? 40, near: 0.1, far: 200 }}
          gl={{
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance',
            toneMapping: ACESFilmicToneMapping,
            outputColorSpace: SRGBColorSpace,
          }}
        >
          <LabelLayer.Provider value={labels}>
            <Suspense fallback={null}>{children}</Suspense>
          </LabelLayer.Provider>
        </Canvas>
      )}
      <div ref={labels} className="stage-labels" aria-hidden="true" />
      {webgl === false && (
        <div className="stage-fallback">Aperçu 3D indisponible sur cet appareil.</div>
      )}
      {top && <div className="stage-top">{top}</div>}
      {overlay && <div className="stage-overlay">{overlay}</div>}
    </div>
  )
}
