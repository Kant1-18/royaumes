'use client'
import { OrbitControls, Sparkles } from '@react-three/drei'
import { type ThreeEvent, useFrame } from '@react-three/fiber'
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Color, type Group, type InstancedMesh, MathUtils, Matrix4 } from 'three'
import { GoodModel } from './goods'
import { Burst, Ink, Mat, PALETTE, RBox, roundedGeometry, SceneLabel, seeded } from './kit'
import { Stage } from './stage'

/**
 * Place du Marché en 3D : une balance au centre et un étal par offre, autour de la place.
 * Les biens cédés sont posés sur le comptoir ; les biens demandés sont rappelés par
 * l'étiquette de l'étal. La scène n'illustre que la liste renvoyée par le serveur.
 */
export interface MarketStall {
  id: string
  /** Biens cédés et demandés, par identifiant (ressource ou objet). */
  give: Partial<Record<string, number>>
  want: Partial<Record<string, number>>
  /** Vrai pour une offre du joueur qui regarde. */
  mine: boolean
  /** Vrai tant qu'une réservation ou un règlement est en cours. */
  pending: boolean
  /** Texte de l'étiquette, au survol et à la sélection. */
  label: string
}

export interface MarketSceneProps {
  stalls: MarketStall[]
  selected?: string | null
  onSelect?: (id: string) => void
  overlay?: ReactNode
  top?: ReactNode
  className?: string
}

/** Nombre maximal d'étals dessinés ; les offres suivantes restent dans la liste 2D. */
export const MAX_STALLS = 10

export function MarketScene(props: MarketSceneProps) {
  return (
    <Stage
      label="Vue en trois dimensions de la place du Marché"
      camera={{ position: [0, 7.5, 11.5], fov: 40 }}
      overlay={props.overlay}
      top={props.top}
      className={props.className}
    >
      <MarketWorld {...props} />
    </Stage>
  )
}

/** Couleurs des auvents : bleu pour le joueur, couleurs vives variées pour les autres. */
const AWNINGS = ['#ec5b4d', '#ffb03b', '#a35ce0', '#2fbfa8', '#ff7aa8', '#7ccb5a']
const awningOf = (stall: MarketStall, index: number) =>
  stall.mine ? '#4d8ff0' : AWNINGS[index % AWNINGS.length]

function MarketWorld({ stalls, selected, onSelect }: MarketSceneProps) {
  const [hovered, setHovered] = useState<string | null>(null)
  useEffect(() => {
    document.body.style.cursor = hovered && onSelect ? 'pointer' : ''
    return () => {
      document.body.style.cursor = ''
    }
  }, [hovered, onSelect])

  // Les étals sont répartis sur un arc, face à la balance ; trois étals fermés décorent
  // une place vide.
  const shown = stalls.slice(0, MAX_STALLS)
  const slots = Math.max(shown.length, 3)
  const placements = useMemo(
    () =>
      Array.from({ length: slots }, (_, i) => {
        const t = slots === 1 ? 0.5 : i / (slots - 1)
        const angle = MathUtils.lerp(-2.4, 2.4, t) + Math.PI
        const radius = 4.6
        return {
          key: `slot-${i}`,
          position: [Math.sin(angle) * radius, 0, Math.cos(angle) * radius + 0.6] as [
            number,
            number,
            number,
          ],
          rotation: angle + Math.PI,
        }
      }),
    [slots],
  )

  return (
    <>
      <fog attach="fog" args={['#cdeeff', 26, 55]} />
      <hemisphereLight args={['#d6f0ff', '#c9a77a', 1.2]} />
      <directionalLight
        position={[6, 12, 7]}
        intensity={2.4}
        color="#fff4dc"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-9}
        shadow-camera-right={9}
        shadow-camera-top={9}
        shadow-camera-bottom={-9}
        shadow-normalBias={0.03}
      />

      <Plaza />
      <Balance />
      {placements.map((placement, i) => {
        const stall = shown[i]
        return stall ? (
          <Stall
            key={stall.id}
            stall={stall}
            color={awningOf(stall, i)}
            position={placement.position}
            rotation={placement.rotation}
            selected={selected === stall.id}
            hovered={hovered === stall.id}
            onHover={setHovered}
            onSelect={onSelect}
          />
        ) : (
          <ClosedStall
            key={placement.key}
            position={placement.position}
            rotation={placement.rotation}
          />
        )
      })}
      <Sparkles
        count={40}
        scale={[16, 5, 16]}
        position={[0, 2.5, 0]}
        size={2.2}
        speed={0.25}
        color="#fffbe6"
        opacity={0.8}
      />

      <OrbitControls
        makeDefault
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        minDistance={8}
        maxDistance={20}
        minPolarAngle={0.45}
        maxPolarAngle={1.25}
        autoRotate={!hovered && !selected}
        autoRotateSpeed={0.25}
        target={[0, 0.6, 0]}
      />
    </>
  )
}

/** Place pavée, bordée de gazon, de quelques arbres et de guirlandes de fanions. */
function Plaza() {
  const paving = useRef<InstancedMesh>(null)
  const stones = useMemo(() => {
    const random = seeded(21)
    const result: { x: number; z: number; color: Color }[] = []
    const light = new Color('#f3dfb6')
    const dark = new Color('#d9bd8a')
    for (let x = -7; x <= 7; x++) {
      for (let z = -6; z <= 7; z++) {
        if (Math.hypot(x, z - 0.5) > 7.2) continue
        result.push({ x: x * 0.98, z: z * 0.98, color: dark.clone().lerp(light, random()) })
      }
    }
    return result
  }, [])
  useLayoutEffect(() => {
    const mesh = paving.current
    if (!mesh) return
    const matrix = new Matrix4()
    stones.forEach((stone, i) => {
      mesh.setMatrixAt(i, matrix.makeTranslation(stone.x, -0.08, stone.z))
      mesh.setColorAt(i, stone.color)
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [stones])

  const trees = [
    [-7.4, -4.2],
    [7.2, -4.6],
    [-8.2, 2.6],
    [8.1, 2.2],
    [-3.6, -7],
    [3.8, -7.2],
  ]
  return (
    <group>
      <mesh receiveShadow position={[0, -0.25, 0.5]}>
        <cylinderGeometry args={[11, 11, 0.3, 64]} />
        <Mat color={PALETTE.grass} />
      </mesh>
      <instancedMesh
        ref={paving}
        args={[roundedGeometry(0.92, 0.16, 0.92), undefined, stones.length]}
        receiveShadow
      >
        <Mat color="#ffffff" />
      </instancedMesh>
      {trees.map(([x, z]) => (
        <group key={`${x}${z}`} position={[x, 0, z]}>
          <mesh castShadow position={[0, 0.4, 0]}>
            <cylinderGeometry args={[0.12, 0.16, 0.8, 12]} />
            <Mat color={PALETTE.woodDark} />
          </mesh>
          <mesh castShadow position={[0, 1.25, 0]}>
            <icosahedronGeometry args={[0.7, 2]} />
            <Mat color={PALETTE.leaf} />
            <Ink thickness={0.04} />
          </mesh>
          <mesh castShadow position={[0.15, 1.85, -0.05]}>
            <icosahedronGeometry args={[0.45, 2]} />
            <Mat color={PALETTE.leafLight} />
          </mesh>
        </group>
      ))}
      {/* Guirlande de fanions au-dessus de la place. */}
      <Bunting />
    </group>
  )
}

/** Fanions colorés suspendus entre deux mâts, qui ondulent au vent. */
function Bunting() {
  const flags = useRef<Group>(null)
  useFrame(({ clock }) => {
    flags.current?.children.forEach((flag, i) => {
      flag.rotation.x = Math.sin(clock.elapsedTime * 2.5 + i * 0.6) * 0.25
    })
  })
  const count = 14
  return (
    <group position={[0, 0, -5.4]}>
      {[-6.2, 6.2].map((x) => (
        <mesh key={x} castShadow position={[x, 1.6, 0]}>
          <cylinderGeometry args={[0.06, 0.08, 3.2, 12]} />
          <Mat color={PALETTE.woodDark} />
        </mesh>
      ))}
      <group ref={flags}>
        {Array.from({ length: count }, (_, i) => {
          const t = i / (count - 1)
          const x = MathUtils.lerp(-6, 6, t)
          const y = 3 - Math.sin(t * Math.PI) * 0.6
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: fanions décoratifs, fixes et ordonnés.
            <mesh key={i} position={[x, y, 0]} rotation={[0, 0, Math.PI]}>
              <coneGeometry args={[0.18, 0.4, 3]} />
              <Mat color={AWNINGS[i % AWNINGS.length]} />
            </mesh>
          )
        })}
      </group>
    </group>
  )
}

/** Balance du Marché, au centre de la place, dont le fléau oscille doucement. */
function Balance() {
  const beam = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (beam.current) beam.current.rotation.z = Math.sin(clock.elapsedTime * 0.8) * 0.12
  })
  return (
    <group position={[0, 0, 0.6]}>
      <mesh castShadow receiveShadow position={[0, 0.2, 0]}>
        <cylinderGeometry args={[0.9, 1, 0.4, 40]} />
        <Mat color="#ebe6da" />
        <Ink />
      </mesh>
      <mesh castShadow position={[0, 1.2, 0]}>
        <cylinderGeometry args={[0.09, 0.12, 1.8, 20]} />
        <Mat color={PALETTE.gold} metalness={0.7} />
        <Ink thickness={0.025} />
      </mesh>
      <group ref={beam} position={[0, 2.1, 0]}>
        <RBox args={[2.2, 0.1, 0.1]} castShadow>
          <Mat color={PALETTE.gold} metalness={0.7} />
          <Ink thickness={0.025} />
        </RBox>
        {[-1, 1].map((side) => (
          <Pan key={side} side={side} />
        ))}
      </group>
      <mesh position={[0, 2.25, 0]}>
        <sphereGeometry args={[0.13, 20, 14]} />
        <Mat color={PALETTE.gold} metalness={0.7} />
      </mesh>
    </group>
  )
}

/** Plateau de la balance : il reste horizontal quand le fléau s'incline. */
function Pan({ side }: { side: number }) {
  const pan = useRef<Group>(null)
  useFrame(() => {
    const parent = pan.current?.parent
    if (pan.current && parent) pan.current.rotation.z = -parent.rotation.z
  })
  return (
    <group ref={pan} position={[side * 1.05, 0, 0]}>
      <mesh position={[0, -0.35, 0]}>
        <cylinderGeometry args={[0.01, 0.01, 0.7, 6]} />
        <Mat color="#6b5a3a" />
      </mesh>
      <mesh castShadow position={[0, -0.72, 0]}>
        <sphereGeometry args={[0.36, 28, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
        <Mat color={PALETTE.gold} metalness={0.7} />
        <Ink thickness={0.025} />
      </mesh>
      <group position={[0, -0.72, 0]} scale={0.8}>
        <GoodModel kind={side < 0 ? 'gold' : 'wood'} amount={side < 0 ? 75 : 50} />
      </group>
    </group>
  )
}

/**
 * Étal d'une offre : comptoir, poteaux et auvent rayé aux couleurs du vendeur, biens cédés
 * sur le comptoir. Il se soulève au survol et à la sélection ; une offre en cours de
 * règlement fait tourner une pièce au-dessus de l'étal.
 */
function Stall({
  stall,
  color,
  position,
  rotation,
  selected,
  hovered,
  onHover,
  onSelect,
}: {
  stall: MarketStall
  color: string
  position: [number, number, number]
  rotation: number
  selected: boolean
  hovered: boolean
  onHover: (id: string | null) => void
  onSelect?: (id: string) => void
}) {
  const group = useRef<Group>(null)
  const coin = useRef<Group>(null)
  const [arrivals, setArrivals] = useState(0)
  // Un nouvel étal apparaît en grandissant, avec un anneau.
  useEffect(() => setArrivals(1), [])
  useFrame(({ clock }, delta) => {
    const g = group.current
    if (g) {
      const target = 1
      g.scale.setScalar(MathUtils.damp(g.scale.x, target, 5, delta))
      g.position.y = MathUtils.damp(g.position.y, hovered || selected ? 0.18 : 0, 8, delta)
    }
    if (coin.current) {
      coin.current.rotation.y = clock.elapsedTime * 3
      coin.current.position.y = 2.6 + Math.sin(clock.elapsedTime * 3) * 0.08
    }
  })

  const goods = Object.entries(stall.give).filter(([, amount]) => (amount ?? 0) > 0)
  return (
    <group position={position} rotation={[0, rotation, 0]}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: groupe three.js, pas un élément HTML ; la même action existe en 2D. */}
      <group
        ref={group}
        scale={0.01}
        onPointerOver={(e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation()
          onHover(stall.id)
        }}
        onPointerOut={() => onHover(null)}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation()
          onSelect?.(stall.id)
        }}
      >
        {/* Comptoir. */}
        <RBox args={[1.7, 0.8, 0.7]} castShadow receiveShadow position={[0, 0.4, 0]}>
          <Mat color={PALETTE.wood} />
          <Ink thickness={0.03} />
        </RBox>
        <RBox args={[1.8, 0.08, 0.8]} castShadow position={[0, 0.84, 0]}>
          <Mat color="#e8c48e" />
        </RBox>
        {/* Poteaux. */}
        {[-0.8, 0.8].map((x) => (
          <mesh key={x} castShadow position={[x, 1.2, -0.32]}>
            <cylinderGeometry args={[0.05, 0.05, 2.4, 12]} />
            <Mat color={PALETTE.woodDark} />
          </mesh>
        ))}
        {/* Auvent rayé, légèrement incliné. */}
        <group position={[0, 2.25, 0.05]} rotation={[0.35, 0, 0]}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <RBox key={i} args={[0.32, 0.06, 1.1]} castShadow position={[-0.8 + i * 0.32, 0, 0]}>
              <Mat color={i % 2 ? '#fff8ec' : color} />
            </RBox>
          ))}
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <mesh
              key={`fringe-${i}`}
              position={[-0.8 + i * 0.32, -0.06, 0.55]}
              rotation={[Math.PI / 2, 0, 0]}
            >
              <cylinderGeometry args={[0.16, 0.16, 0.06, 16, 1, false, 0, Math.PI]} />
              <Mat color={i % 2 ? '#fff8ec' : color} />
            </mesh>
          ))}
        </group>
        {/* Biens cédés, posés sur le comptoir. */}
        {goods.map(([kind, amount], i) => (
          <group key={kind} position={[(i - (goods.length - 1) / 2) * 0.6, 0.88, 0.05]} scale={1.3}>
            <GoodModel kind={kind} amount={amount} />
          </group>
        ))}
        {stall.pending && (
          <group ref={coin} position={[0, 2.6, 0.2]}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.16, 0.16, 0.04, 24]} />
              <Mat color={PALETTE.gold} emissive={PALETTE.gold} emissiveIntensity={0.5} />
              <Ink thickness={0.015} />
            </mesh>
          </group>
        )}
      </group>
      {/* Socle lumineux au survol et à la sélection. */}
      {(hovered || selected) && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
          <ringGeometry args={[1.15, 1.28, 48]} />
          <meshBasicMaterial
            color={selected ? PALETTE.gold : '#ffffff'}
            transparent
            opacity={0.9}
            toneMapped={false}
          />
        </mesh>
      )}
      <Burst trigger={arrivals} color={stall.mine ? '#7aa7ff' : PALETTE.gold} radius={1.3} />
      <SceneLabel
        text={stall.label}
        selected={selected || stall.mine}
        visible={hovered || selected}
        position={[0, 3.1, 0]}
      />
    </group>
  )
}

/** Étal fermé, sous sa bâche, auvent roulé : il meuble la place quand peu d'offres sont publiées. */
function ClosedStall({
  position,
  rotation,
}: {
  position: [number, number, number]
  rotation: number
}) {
  return (
    <group position={position} rotation={[0, rotation, 0]}>
      <RBox args={[1.7, 0.8, 0.7]} castShadow receiveShadow position={[0, 0.4, 0]}>
        <Mat color="#b98656" />
        <Ink thickness={0.03} />
      </RBox>
      {/* Bâche tendue sur le comptoir. */}
      <RBox args={[1.82, 0.22, 0.82]} castShadow position={[0, 0.86, 0]}>
        <Mat color="#d8c7a6" />
      </RBox>
      {[-0.8, 0.8].map((x) => (
        <mesh key={x} castShadow position={[x, 1.2, -0.32]}>
          <cylinderGeometry args={[0.05, 0.05, 2.4, 12]} />
          <Mat color={PALETTE.woodDark} />
        </mesh>
      ))}
      {/* Auvent roulé en haut des poteaux. */}
      <mesh castShadow position={[0, 2.3, -0.32]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.13, 0.13, 1.8, 20]} />
        <Mat color="#c9b48e" />
        <Ink thickness={0.02} />
      </mesh>
      {[0, 1].map((i) => (
        <RBox key={i} args={[0.3, 0.3, 0.3]} castShadow position={[-0.55 + i * 0.4, 0.15, 0.62]}>
          <Mat color={PALETTE.wood} />
        </RBox>
      ))}
    </group>
  )
}
