'use client'
import { OrbitControls, Sparkles } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { type Group, MathUtils, type Mesh, type MeshBasicMaterial } from 'three'
import { ItemModel } from './goods'
import { Burst, Flame, Ink, Mat, PALETTE, RBox, SceneLabel, Smoke, seeded } from './kit'
import { Stage } from './stage'

/**
 * Atelier de la Forge en 3D : un four au fond, une enclume par place de fabrication, et les
 * objets possédés exposés sur des présentoirs. La scène ne fait qu'illustrer la vue de
 * l'atelier renvoyée par le serveur.
 */
export interface ForgeJob {
  id: string
  recipe: string
  /** paying : paiement en attente ; forging : fabrication en cours. */
  status: 'paying' | 'forging'
  /** Avancement de la fabrication, de 0 à 1. */
  progress: number
}

export interface ForgeSceneProps {
  /** Nombre de places de l'atelier ; 0 si la forge du village n'est pas construite. */
  capacity: number
  jobs: ForgeJob[]
  /** Objets possédés, par recette. */
  inventory: Record<string, number>
  /** Ordre d'affichage et libellés des objets. */
  recipes: readonly string[]
  labels?: Record<string, string>
  overlay?: ReactNode
  top?: ReactNode
  className?: string
}

export function ForgeScene(props: ForgeSceneProps) {
  return (
    <Stage
      label="Vue en trois dimensions de l'atelier de la Forge"
      camera={{ position: [0, 5, 8.4], fov: 40 }}
      tone="dungeon"
      overlay={props.overlay}
      top={props.top}
      className={props.className}
    >
      <ForgeWorld {...props} />
    </Stage>
  )
}

/** Position des enclumes : un arc de cercle devant le four, sur deux rangs au-delà de cinq. */
function stationPositions(count: number): [number, number, number][] {
  const result: [number, number, number][] = []
  const rows = count > 5 ? [Math.ceil(count / 2), Math.floor(count / 2)] : [count]
  rows.forEach((n, row) => {
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0 : i / (n - 1) - 0.5
      result.push([t * Math.min(7, n * 1.6), 0, 0.6 + row * 1.7 - Math.abs(t) * 0.8])
    }
  })
  return result
}

function ForgeWorld({ capacity, jobs, inventory, recipes, labels }: ForgeSceneProps) {
  const lit = capacity > 0
  const stations = useMemo(() => stationPositions(Math.max(1, Math.min(capacity, 10))), [capacity])

  return (
    <>
      <color attach="background" args={['#1a1220']} />
      <fog attach="fog" args={['#1a1220', 11, 24]} />
      <ambientLight intensity={lit ? 0.5 : 0.3} color="#d6c8ff" />
      <hemisphereLight args={['#ffcfa0', '#24182c', lit ? 0.7 : 0.35]} />
      <directionalLight
        position={[4, 9, 6]}
        intensity={0.9}
        color="#fff0dc"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-normalBias={0.03}
      />
      <pointLight position={[0, 3.5, 5]} intensity={4} distance={12} color="#ffd2a8" />

      <Workshop lit={lit} />
      {stations.map((position, i) => (
        <Station
          // biome-ignore lint/suspicious/noArrayIndexKey: une place d'atelier est repérée par son rang.
          key={i}
          position={position}
          job={lit ? jobs[i] : undefined}
          label={jobs[i] && labels ? labels[jobs[i].recipe] : undefined}
          disabled={!lit}
        />
      ))}
      <Showcase recipes={recipes} inventory={inventory} labels={labels} />

      <OrbitControls
        makeDefault
        enablePan={false}
        enableDamping
        minDistance={6}
        maxDistance={13}
        minPolarAngle={0.55}
        maxPolarAngle={1.3}
        minAzimuthAngle={-0.8}
        maxAzimuthAngle={0.8}
        target={[0, 0.8, -0.6]}
      />
    </>
  )
}

/** Sol, murs, four à charbon avec sa cheminée, soufflet et outils accrochés. */
function Workshop({ lit }: { lit: boolean }) {
  const planks = useMemo(() => {
    const random = seeded(5)
    return Array.from({ length: 12 }, (_, i) => ({
      key: i,
      x: -5.5 + i,
      color: random() > 0.5 ? '#7a5a4a' : '#6c4f42',
    }))
  }, [])
  const glow = useRef<Mesh>(null)
  useFrame(({ clock }) => {
    if (!glow.current) return
    const material = glow.current.material as MeshBasicMaterial
    material.opacity = lit ? 0.75 + Math.sin(clock.elapsedTime * 3) * 0.15 : 0.15
  })
  return (
    <group>
      {/* Plancher et murs. */}
      {planks.map((plank) => (
        <RBox key={plank.key} args={[0.96, 0.16, 9]} receiveShadow position={[plank.x, -0.08, 0]}>
          <Mat color={plank.color} />
        </RBox>
      ))}
      <RBox args={[12, 5, 0.4]} receiveShadow position={[0, 2.4, -4.2]}>
        <Mat color="#4e4668" />
      </RBox>
      {[-6, 6].map((x) => (
        <RBox key={x} args={[0.4, 5, 9]} receiveShadow position={[x, 2.4, 0]}>
          <Mat color="#453e5c" />
        </RBox>
      ))}
      {/* Four : dôme de pierre, gueule incandescente et cheminée. */}
      <group position={[0, 0, -3.2]}>
        <mesh castShadow position={[0, 0.2, 0]} scale={[1, 0.85, 0.8]}>
          <sphereGeometry args={[1.4, 40, 24, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <Mat color="#b7b0cc" />
          <Ink thickness={0.03} />
        </mesh>
        <RBox args={[3, 0.4, 2.4]} castShadow position={[0, 0.2, 0]}>
          <Mat color="#968fb0" />
          <Ink thickness={0.03} />
        </RBox>
        <mesh ref={glow} position={[0, 0.75, 1.13]} scale={[1, 0.8, 1]}>
          <circleGeometry args={[0.45, 32, 0, Math.PI]} />
          <meshBasicMaterial color={PALETTE.ember} transparent toneMapped={false} />
        </mesh>
        <mesh position={[0, 0.58, 1.12]}>
          <planeGeometry args={[0.9, 0.35]} />
          <meshBasicMaterial color={lit ? '#ffb347' : '#3a2a2a'} toneMapped={false} />
        </mesh>
        {lit && (
          <group position={[0, 0.5, 1.2]}>
            <Flame scale={1.6} intensity={7} distance={8} seed={3} />
          </group>
        )}
        <mesh castShadow position={[0.6, 2.4, -0.3]}>
          <cylinderGeometry args={[0.28, 0.34, 2.6, 24]} />
          <Mat color="#968fb0" />
          <Ink thickness={0.03} />
        </mesh>
        {lit && (
          <group position={[0.6, 3.7, -0.3]}>
            <Smoke count={6} color="#b9b2c9" />
          </group>
        )}
      </group>
      {/* Soufflet et seau d'eau. */}
      <group position={[-1.9, 0, -3.7]} rotation={[0, 0.4, 0]}>
        <mesh castShadow position={[0, 0.3, 0]} scale={[1, 0.45, 1.4]}>
          <sphereGeometry args={[0.35, 24, 16]} />
          <Mat color="#8f5a33" />
          <Ink thickness={0.02} />
        </mesh>
        <mesh position={[0, 0.3, 0.55]} rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.08, 0.3, 16]} />
          <Mat color={PALETTE.iron} metalness={0.7} />
        </mesh>
      </group>
      <group position={[1.95, 0, -3.7]}>
        <mesh castShadow position={[0, 0.25, 0]}>
          <cylinderGeometry args={[0.32, 0.26, 0.5, 24]} />
          <Mat color={PALETTE.wood} />
          <Ink thickness={0.02} />
        </mesh>
        <mesh position={[0, 0.46, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.28, 24]} />
          <Mat color="#5ab8ff" />
        </mesh>
      </group>
    </group>
  )
}

/**
 * Place de l'atelier : une enclume, et, si une commande l'occupe, l'objet en cours. Le marteau
 * frappe pendant la fabrication, l'objet passe du rouge braise à sa couleur finale, et un
 * anneau au sol indique l'avancement. Un objet terminé fait jaillir des étincelles.
 */
function Station({
  position,
  job,
  label,
  disabled,
}: {
  position: [number, number, number]
  job?: ForgeJob
  label?: string
  disabled: boolean
}) {
  const hammer = useRef<Group>(null)
  const item = useRef<Group>(null)
  const forging = job?.status === 'forging'

  // Une commande qui quitte la place (objet forgé) déclenche une gerbe d'étincelles.
  const [done, setDone] = useState(0)
  const previous = useRef(job?.id)
  useEffect(() => {
    if (previous.current && previous.current !== job?.id) setDone((n) => n + 1)
    previous.current = job?.id
  }, [job?.id])

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (hammer.current) {
      // Frappe : levée lente, chute rapide.
      const phase = (t * 1.6) % 1
      const swing = forging ? (phase < 0.75 ? phase / 0.75 : 1 - (phase - 0.75) / 0.25) : 0.2
      hammer.current.rotation.z = MathUtils.lerp(-0.1, 1.2, swing)
    }
    if (item.current) {
      item.current.rotation.y = job?.status === 'paying' ? t * 1.5 : 0
      item.current.position.y = job?.status === 'paying' ? 0.75 + Math.sin(t * 2) * 0.05 : 0.62
    }
  })

  const progress = job ? Math.max(0.02, Math.min(1, job.progress)) : 0
  return (
    <group position={position}>
      {/* Billot et enclume. */}
      <mesh castShadow receiveShadow position={[0, 0.18, 0]}>
        <cylinderGeometry args={[0.32, 0.36, 0.36, 24]} />
        <Mat color={disabled ? '#5c4a40' : PALETTE.woodDark} />
        <Ink thickness={0.02} />
      </mesh>
      <group position={[0, 0.36, 0]}>
        <RBox args={[0.34, 0.12, 0.26]} castShadow position={[0, 0.06, 0]}>
          <Mat color="#4b5263" />
        </RBox>
        <RBox args={[0.18, 0.12, 0.16]} position={[0, 0.16, 0]}>
          <Mat color="#4b5263" />
        </RBox>
        <RBox args={[0.6, 0.1, 0.26]} castShadow position={[0, 0.25, 0]}>
          <Mat color="#5d6578" metalness={0.6} />
          <Ink thickness={0.02} />
        </RBox>
        <mesh position={[0.36, 0.25, 0]} rotation={[0, 0, -Math.PI / 2]}>
          <coneGeometry args={[0.1, 0.22, 20]} />
          <Mat color="#5d6578" metalness={0.6} />
        </mesh>
      </group>
      {/* Marteau, qui pivote autour de son manche. */}
      <group ref={hammer} position={[-0.55, 0.9, 0.1]}>
        <mesh position={[0.25, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.025, 0.025, 0.5, 10]} />
          <Mat color={PALETTE.wood} />
        </mesh>
        <RBox args={[0.12, 0.2, 0.12]} castShadow position={[0.5, 0, 0]}>
          <Mat color={PALETTE.iron} metalness={0.7} />
          <Ink thickness={0.015} />
        </RBox>
      </group>
      {/* Objet en cours. */}
      {job && (
        <group
          ref={item}
          position={[0, 0.62, 0]}
          rotation={[job.status === 'forging' ? -Math.PI / 2 : 0, 0, 0]}
          scale={0.7}
        >
          <ItemModel kind={job.recipe} glow={forging ? 1 - progress : 0} />
        </group>
      )}
      {job?.status === 'paying' && (
        <mesh position={[0, 1.35, 0]}>
          <cylinderGeometry args={[0.1, 0.1, 0.03, 20]} />
          <Mat color={PALETTE.gold} emissive={PALETTE.gold} emissiveIntensity={0.5} />
        </mesh>
      )}
      {forging && (
        <Sparkles
          count={14}
          scale={[0.6, 0.5, 0.6]}
          position={[0, 0.9, 0]}
          size={4}
          speed={2}
          color={PALETTE.ember}
        />
      )}
      {/* Anneau d'avancement. */}
      {job && (
        <>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
            <ringGeometry args={[0.55, 0.64, 48]} />
            <meshBasicMaterial color="#000000" transparent opacity={0.35} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, Math.PI / 2]} position={[0, 0.025, 0]}>
            <ringGeometry args={[0.55, 0.64, 48, 1, 0, Math.PI * 2 * progress]} />
            <meshBasicMaterial color={forging ? PALETTE.gold : '#7aa7ff'} toneMapped={false} />
          </mesh>
        </>
      )}
      <Burst trigger={done} color={PALETTE.gold} radius={1.2} />
      {done > 0 && (
        <Sparkles
          key={done}
          count={24}
          scale={[1.2, 1.4, 1.2]}
          position={[0, 1, 0]}
          size={6}
          speed={1.4}
          color={PALETTE.gold}
        />
      )}
      {label && <SceneLabel text={label} position={[0, 1.6, 0]} />}
    </group>
  )
}

/** Présentoirs du fond : chaque objet possédé y est exposé, avec sa quantité. */
function Showcase({
  recipes,
  inventory,
  labels,
}: {
  recipes: readonly string[]
  inventory: Record<string, number>
  labels?: Record<string, string>
}) {
  return (
    <group position={[0, 0, -2.2]}>
      {recipes.map((recipe, i) => {
        const x = (i - (recipes.length - 1) / 2) * 1.05 + (i >= recipes.length / 2 ? 1.6 : -1.6)
        return (
          <Pedestal
            key={recipe}
            recipe={recipe}
            count={inventory[recipe] ?? 0}
            label={labels?.[recipe]}
            position={[x, 0, Math.abs(x) * 0.12]}
          />
        )
      })}
    </group>
  )
}

function Pedestal({
  recipe,
  count,
  label,
  position,
}: {
  recipe: string
  count: number
  label?: string
  position: [number, number, number]
}) {
  const item = useRef<Group>(null)
  const [gains, setGains] = useState(0)
  const previous = useRef(count)
  useEffect(() => {
    if (count > previous.current) setGains((n) => n + 1)
    previous.current = count
  }, [count])
  useFrame(({ clock }) => {
    if (item.current) {
      item.current.rotation.y = clock.elapsedTime * 0.6
      item.current.position.y = 0.72 + Math.sin(clock.elapsedTime * 1.4 + position[0]) * 0.04
    }
  })
  const owned = count > 0
  return (
    <group position={position}>
      <mesh castShadow receiveShadow position={[0, 0.3, 0]}>
        <cylinderGeometry args={[0.26, 0.32, 0.6, 24]} />
        <Mat color={owned ? '#d8d2ea' : '#6f6888'} />
        <Ink thickness={0.02} />
      </mesh>
      <group ref={item} position={[0, 0.72, 0]} scale={0.75}>
        {owned ? (
          <ItemModel kind={recipe} />
        ) : (
          <mesh position={[0, 0.2, 0]}>
            <icosahedronGeometry args={[0.12, 2]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.12} />
          </mesh>
        )}
      </group>
      <Burst trigger={gains} color={PALETTE.gold} radius={0.9} />
      {label && owned && (
        <SceneLabel text={`${label} × ${count}`} selected position={[0, 1.45, 0]} />
      )}
    </group>
  )
}
