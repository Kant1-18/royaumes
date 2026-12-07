'use client'
import { Outlines } from '@react-three/drei'
import { type ThreeElements, useFrame, useThree } from '@react-three/fiber'
import { type ReactNode, useContext, useEffect, useMemo, useRef } from 'react'
import {
  type BufferGeometry,
  CanvasTexture,
  DataTexture,
  type Group,
  type Mesh,
  type MeshStandardMaterial,
  NearestFilter,
  type PointLight,
  type Sprite,
  SRGBColorSpace,
  Vector3,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { LabelLayer } from './stage'

/**
 * Petites pièces réutilisables des scènes : matériau « toon », boîtes arrondies,
 * contours, fumée, flammes.
 * Tout est construit à partir de formes simples : aucune ressource n'est téléchargée.
 */

/** Couleurs des scènes, accordées à la palette de l'interface. */
export const PALETTE = {
  grass: '#7ccb5a',
  grassDark: '#5aa845',
  dirt: '#c48a52',
  path: '#f0d59a',
  rock: '#a9b1c4',
  rockDark: '#8790a6',
  wood: '#d0904e',
  woodDark: '#8f5a33',
  roof: '#ec5b4d',
  roofBlue: '#4d8ff0',
  stone: '#ebe6da',
  stoneLight: '#fbf8f0',
  gold: '#ffc83d',
  ember: '#ff8a3d',
  leaf: '#38b25a',
  leafLight: '#86dc6a',
  cloud: '#ffffff',
  iron: '#7d8799',
} as const

/** Générateur pseudo-aléatoire déterministe : la scène est identique à chaque visite. */
export function seeded(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/**
 * Dégradé de l'ombrage « toon » : trois tons francs (ombre, demi-teinte, lumière), partagés par
 * tous les matériaux. C'est lui qui donne l'aspect dessin animé, pour un coût quasi nul.
 */
const TOON_RAMP = (() => {
  const texture = new DataTexture(
    new Uint8Array([110, 110, 110, 255, 190, 190, 190, 255, 255, 255, 255, 255]),
    3,
    1,
  )
  texture.minFilter = NearestFilter
  texture.magFilter = NearestFilter
  texture.generateMipmaps = false
  texture.needsUpdate = true
  return texture
})()

/** Couleur des contours encrés. */
export const INK = '#2a1a12'

/**
 * Matériau « toon » : ombrage en aplats doux, sans facettes. Les propriétés roughness et
 * metalness sont acceptées pour compatibilité, mais un éclat métallique se traduit
 * simplement par une légère lueur.
 */
export function Mat({
  color,
  emissive,
  emissiveIntensity = 0,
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
    <meshToonMaterial
      color={color}
      gradientMap={TOON_RAMP}
      emissive={emissive ?? (metalness > 0.5 ? color : '#000000')}
      emissiveIntensity={emissive ? emissiveIntensity : metalness > 0.5 ? 0.12 : 0}
      transparent={transparent}
      opacity={opacity}
    />
  )
}

/**
 * Boîte aux arêtes arrondies, géométrie mise en cache par dimensions : deux boîtes de même
 * taille partagent la même géométrie. Le rayon s'adapte à la plus petite dimension.
 */
const roundedCache = new Map<string, BufferGeometry>()
export function roundedGeometry(w: number, h: number, d: number) {
  const key = `${w}|${h}|${d}`
  let geometry = roundedCache.get(key)
  if (!geometry) {
    const radius = Math.min(w, h, d) * 0.22
    geometry = new RoundedBoxGeometry(w, h, d, 2, radius)
    roundedCache.set(key, geometry)
  }
  return geometry
}

export function RBox({
  args,
  children,
  ...props
}: { args: [number, number, number]; children?: ReactNode } & Omit<ThreeElements['mesh'], 'args'>) {
  return (
    <mesh geometry={roundedGeometry(args[0], args[1], args[2])} {...props}>
      {children}
    </mesh>
  )
}

/**
 * Contour encré, réservé aux silhouettes principales : il ajoute un rendu par objet.
 * L'épaisseur s'exprime en unités de la scène : la valeur par défaut convient au village,
 * vu de loin ; le donjon, vu de près, en passe une plus fine.
 */
export function Ink({ thickness = 0.045 }: { thickness?: number }) {
  return <Outlines thickness={thickness} color={INK} />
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
          <icosahedronGeometry args={[1, 2]} />
          <meshToonMaterial
            color={color}
            gradientMap={TOON_RAMP}
            transparent
            opacity={0}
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
          <coneGeometry args={[0.12, 0.42, 16]} />
          <meshBasicMaterial color={color} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0.13, 0]}>
          <coneGeometry args={[0.07, 0.26, 16]} />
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
  variant = 'tag',
}: {
  text: string
  selected?: boolean
  visible?: boolean
  position?: [number, number, number]
  /** tag : étiquette d'un nom ; bubble : bulle de dialogue. */
  variant?: 'tag' | 'bubble'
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
    span.dataset.variant = variant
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
