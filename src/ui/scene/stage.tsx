'use client'
import { PerformanceMonitor } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { createContext, type ReactNode, Suspense, useEffect, useRef, useState } from 'react'
import { NeutralToneMapping, SRGBColorSpace } from 'three'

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
  const frame = useRef<HTMLDivElement>(null)

  // Fluidité : la scène n'est dessinée que lorsqu'elle est visible à l'écran et que l'onglet
  // est actif ; la résolution baisse d'elle-même si l'appareil peine à suivre.
  const [visible, setVisible] = useState(true)
  const [dpr, setDpr] = useState(1.5)
  useEffect(() => {
    setDpr(Math.min(window.devicePixelRatio || 1, 1.5))
    const node = frame.current
    if (!node) return
    let onScreen = true
    const update = () => setVisible(onScreen && !document.hidden)
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting
      update()
    })
    observer.observe(node)
    document.addEventListener('visibilitychange', update)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', update)
    }
  }, [])

  return (
    <div ref={frame} className={['stage', className].filter(Boolean).join(' ')} data-tone={tone}>
      {webgl && (
        <Canvas
          aria-label={label}
          role="img"
          shadows
          dpr={dpr}
          frameloop={visible ? 'always' : 'never'}
          camera={{ position: camera.position, fov: camera.fov ?? 40, near: 0.1, far: 200 }}
          gl={{
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance',
            toneMapping: NeutralToneMapping,
            outputColorSpace: SRGBColorSpace,
          }}
        >
          <PerformanceMonitor
            onDecline={() => setDpr(1)}
            onIncline={() => setDpr(Math.min(window.devicePixelRatio || 1, 1.5))}
          />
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
