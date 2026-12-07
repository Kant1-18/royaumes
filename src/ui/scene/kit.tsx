'use client'
import { useFrame, useThree } from '@react-three/fiber'
import { useContext, useEffect, useMemo, useRef } from 'react'
import {
  CanvasTexture,
  type Group,
  type Mesh,
  type MeshStandardMaterial,
  type PointLight,
  type Sprite,
  SRGBColorSpace,
  Vector3,
} from 'three'
import { LabelLayer } from './stage'

/**
 * Petites pièces réutilisables des scènes : matériaux « low poly », fumée, flammes.
 * Tout est construit à partir de formes simples : aucune ressource n'est téléchargée.
 */

/** Couleurs des scènes, accordées à la palette de l'interface. */
export const PALETTE = {
  grass: '#5f9a4c',
  grassDark: '#4a7d3c',
  dirt: '#7a5a3a',
  rock: '#6d6f78',
  rockDark: '#4b4c55',
  wood: '#9b6a3c',
  woodDark: '#6b4527',
  roof: '#a8473b',
  roofBlue: '#3e5d8f',
  stone: '#a7a9b3',
  stoneLight: '#c9cbd3',
  gold: '#f2c14e',
  ember: '#ff8a3d',
  leaf: '#3f7f46',
  leafLight: '#62a85a',
  cloud: '#f4f1ea',
  iron: '#5b6270',
} as const

/** Générateur pseudo-aléatoire déterministe : la scène est identique à chaque visite. */
export function seeded(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** Matériau standard à facettes, pour l'aspect « low poly ». */
export function Mat({
  color,
  emissive,
  emissiveIntensity = 0,
  roughness = 0.85,
  metalness = 0,
  transparent,
  opacity,
}: {
  color: string
  emissive?: string
  emissiveIntensity?: number
  roughness?: number
  metalness?: number
  transparent?: boolean
  opacity?: number
}) {
  return (
    <meshStandardMaterial
      color={color}
      emissive={emissive ?? '#000000'}
      emissiveIntensity={emissiveIntensity}
      roughness={roughness}
      metalness={metalness}
      flatShading
      transparent={transparent}
      opacity={opacity}
    />
  )
}

/** Panache de fumée : des sphères qui montent, grossissent et s'effacent. */
export function Smoke({
  count = 6,
  color = '#d9d4cc',
  active = true,
  speed = 1,
}: {
  count?: number
  color?: string
  active?: boolean
  speed?: number
}) {
  const puffs = useRef<(Mesh | null)[]>([])
  const offsets = useMemo(() => Array.from({ length: count }, (_, i) => i / count), [count])
  useFrame(({ clock }) => {
    if (!active) return
    const t = clock.elapsedTime * 0.35 * speed
    puffs.current.forEach((puff, i) => {
      if (!puff) return
      const p = (t + offsets[i]) % 1
      puff.position.set(Math.sin((t + i) * 2) * 0.12 * p, p * 1.8, Math.cos(t + i) * 0.1 * p)
      puff.scale.setScalar(0.12 + p * 0.38)
      ;(puff.material as MeshStandardMaterial).opacity = (1 - p) * 0.55
    })
  })
  return (
    <group>
      {offsets.map((offset, i) => (
        <mesh
          key={offset}
          ref={(m) => {
            puffs.current[i] = m
          }}
        >
          <icosahedronGeometry args={[1, 0]} />
          <meshStandardMaterial
            color={color}
            transparent
            opacity={0}
            flatShading
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  )
}

/** Flamme vacillante avec sa lumière : torches du donjon, foyer de la forge. */
export function Flame({
  scale = 1,
  intensity = 6,
  distance = 6,
  color = PALETTE.ember,
  seed = 1,
}: {
  scale?: number
  intensity?: number
  distance?: number
  color?: string
  seed?: number
}) {
  const flame = useRef<Group>(null)
  const light = useRef<PointLight>(null)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime * 8 + seed * 13
    const flicker = 0.85 + Math.sin(t) * 0.08 + Math.sin(t * 2.3) * 0.05 + Math.sin(t * 5.7) * 0.03
    if (flame.current) flame.current.scale.set(scale, scale * flicker * 1.1, scale)
    if (light.current) light.current.intensity = intensity * flicker
  })
  return (
    <group>
      <group ref={flame}>
        <mesh position={[0, 0.18, 0]}>
          <coneGeometry args={[0.12, 0.42, 6]} />
          <meshBasicMaterial color={color} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0.13, 0]}>
          <coneGeometry args={[0.07, 0.26, 6]} />
          <meshBasicMaterial color="#ffe29a" toneMapped={false} />
        </mesh>
      </group>
      <pointLight
        ref={light}
        color={color}
        intensity={intensity}
        distance={distance}
        decay={1.6}
        position={[0, 0.4, 0]}
      />
    </group>
  )
}

/** Anneau qui s'élargit et s'efface : signale une amélioration ou un soin. */
export function Burst({
  trigger,
  color = PALETTE.gold,
  radius = 1.6,
}: {
  trigger: number
  color?: string
  radius?: number
}) {
  const ring = useRef<Mesh>(null)
  const start = useRef<number | null>(null)
  const seen = useRef(trigger)
  useFrame(({ clock }) => {
    if (trigger !== seen.current) {
      seen.current = trigger
      start.current = clock.elapsedTime
    }
    const mesh = ring.current
    if (!mesh) return
    if (start.current === null) {
      mesh.visible = false
      return
    }
    const p = (clock.elapsedTime - start.current) / 1.1
    if (p >= 1) {
      start.current = null
      mesh.visible = false
      return
    }
    mesh.visible = true
    mesh.scale.setScalar(0.2 + p * radius)
    mesh.position.y = 0.05 + p * 0.6
    ;(mesh.material as MeshStandardMaterial).opacity = 1 - p
  })
  return (
    <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
      <torusGeometry args={[1, 0.06, 8, 48]} />
      <meshStandardMaterial
        color={color}
        emissive={color}
        emissiveIntensity={2}
        transparent
        toneMapped={false}
      />
    </mesh>
  )
}

/**
 * Chiffre flottant (dégâts, soins) dessiné dans une texture : il monte, grossit puis s'efface,
 * à partir de l'instant start de l'horloge de la scène. Aucun élément HTML n'est créé.
 */
export function FloatingText({
  text,
  color,
  start,
  position,
}: {
  text: string
  color: string
  start: number
  position: [number, number, number]
}) {
  const sprite = useRef<Sprite>(null)
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 128
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.font = 'bold 84px Georgia, serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.lineWidth = 12
      ctx.strokeStyle = 'rgba(10, 6, 4, 0.9)'
      ctx.strokeText(text, 128, 66)
      ctx.fillStyle = color
      ctx.fillText(text, 128, 66)
    }
    const result = new CanvasTexture(canvas)
    result.colorSpace = SRGBColorSpace
    return result
  }, [text, color])
  useEffect(() => () => texture.dispose(), [texture])

  useFrame(({ clock }) => {
    const s = sprite.current
    if (!s) return
    const p = (clock.elapsedTime - start) / 1.6
    if (p < 0 || p > 1) {
      s.visible = false
      return
    }
    s.visible = true
    const pop = p < 0.15 ? 0.6 + (p / 0.15) * 0.6 : 1.2 - Math.min(0.2, (p - 0.15) * 0.5)
    s.scale.set(0.9 * pop, 0.45 * pop, 1)
    s.position.set(position[0], position[1] + p * 0.9, position[2])
    s.material.opacity = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3
  })
  return (
    <sprite ref={sprite} visible={false} renderOrder={10}>
      <spriteMaterial map={texture} transparent depthTest={false} toneMapped={false} />
    </sprite>
  )
}

/**
 * Étiquette HTML attachée à un point de la scène. L'élément est créé et déplacé directement
 * dans le calque de la scène, à chaque image : aucune racine React n'est créée ni détruite.
 */
export function SceneLabel({
  text,
  selected = false,
  visible = true,
  position = [0, 0, 0],
}: {
  text: string
  selected?: boolean
  visible?: boolean
  position?: [number, number, number]
}) {
  const layer = useContext(LabelLayer)
  const anchor = useRef<Group>(null)
  const element = useRef<HTMLSpanElement | null>(null)
  const size = useThree((state) => state.size)
  const camera = useThree((state) => state.camera)
  const point = useMemo(() => new Vector3(), [])

  useEffect(() => {
    const container = layer.current
    if (!container) return
    const span = document.createElement('span')
    span.className = 'scene-label'
    container.appendChild(span)
    element.current = span
    return () => {
      span.remove()
      element.current = null
    }
  }, [layer])

  useEffect(() => {
    const span = element.current
    if (!span) return
    span.textContent = text
    span.dataset.selected = String(selected)
    span.dataset.visible = String(visible)
  })

  useFrame(() => {
    const span = element.current
    if (!span || !anchor.current) return
    anchor.current.getWorldPosition(point)
    point.project(camera)
    const behind = point.z > 1
    const x = ((point.x + 1) / 2) * size.width
    const y = ((1 - point.y) / 2) * size.height
    span.style.left = `${x}px`
    span.style.top = `${y}px`
    span.style.display = behind ? 'none' : ''
  })

  return <group ref={anchor} position={position} />
}
