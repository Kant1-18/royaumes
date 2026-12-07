'use client'
import { OrbitControls, Sparkles } from '@react-three/drei'
import { type ThreeEvent, useFrame } from '@react-three/fiber'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { type Group, MathUtils } from 'three'
import { Burst, Flame, Ink, Mat, PALETTE, RBox, SceneLabel, Smoke, seeded } from './kit'
import { patronLook } from './patrons'
import { Stage } from './stage'

/**
 * Salle de la Taverne en 3D : une cheminée, un comptoir et des tables où s'attablent les
 * joueurs présents. Le dernier message de chaque joueur s'affiche un instant dans une bulle
 * au-dessus de lui. La scène n'illustre que la présence et les messages reçus du serveur.
 */
export interface TavernPatron {
  id: string
  name: string
  /** Vrai pour le joueur qui regarde. */
  me: boolean
  /** Dernier message du joueur : un nouvel identifiant fait apparaître sa bulle. */
  said?: { id: number; body: string }
}

export interface TavernSceneProps {
  patrons: TavernPatron[]
  overlay?: ReactNode
  top?: ReactNode
  className?: string
}

export function TavernScene(props: TavernSceneProps) {
  return (
    <Stage
      label="Vue en trois dimensions de la salle de la Taverne"
      camera={{ position: [0, 5.2, 9.2], fov: 40 }}
      tone="dungeon"
      overlay={props.overlay}
      top={props.top}
      className={props.className}
    >
      <TavernWorld {...props} />
    </Stage>
  )
}

/** Tables de la salle, et places autour de chacune. */
const TABLES: [number, number][] = [
  [-2.6, 0.2],
  [0.4, 1.4],
  [3.1, 0.1],
  [-1.2, 2.9],
]
/** Angles des tabourets : les places du fond d'abord, celles côté caméra ensuite. */
const STOOLS = [Math.PI * 0.3, -Math.PI * 0.3, Math.PI * 0.75, -Math.PI * 0.75]
const SEATS_PER_TABLE = STOOLS.length
/** Places debout au comptoir, pour les joueurs qui n'ont plus de chaise. */
const BAR_SPOTS = 6

interface Seat {
  position: [number, number, number]
  /** Orientation du joueur, tourné vers le centre de sa table ou vers la salle. */
  rotation: number
  seated: boolean
}

/** Chaises autour des tables, puis places au comptoir. */
const SEATS: Seat[] = (() => {
  const seats: Seat[] = []
  for (let seat = 0; seat < SEATS_PER_TABLE; seat++) {
    for (const [x, z] of TABLES) {
      // Les places côté caméra sont remplies en dernier : elles masqueraient la table.
      const angle = STOOLS[seat]
      seats.push({
        position: [x + Math.sin(angle) * 0.95, 0, z - Math.cos(angle) * 0.95],
        rotation: -angle,
        seated: true,
      })
    }
  }
  for (let i = 0; i < BAR_SPOTS; i++) {
    seats.push({ position: [1.2 + i * 0.75, 0, -2.2], rotation: 0, seated: false })
  }
  return seats
})()

function TavernWorld({ patrons }: TavernSceneProps) {
  const [hovered, setHovered] = useState<string | null>(null)
  useEffect(() => {
    document.body.style.cursor = hovered ? 'pointer' : ''
    return () => {
      document.body.style.cursor = ''
    }
  }, [hovered])

  const shown = patrons.slice(0, SEATS.length)
  return (
    <>
      <fog attach="fog" args={['#2a1712', 14, 30]} />
      <hemisphereLight args={['#ffe2b8', '#4a2a1c', 0.9]} />
      <directionalLight
        position={[3, 9, 6]}
        intensity={1.4}
        color="#ffe9c9"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
        shadow-normalBias={0.03}
      />
      <Hall />
      {TABLES.map(([x, z], i) => (
        <Table key={`${x}${z}`} position={[x, 0, z]} seed={i + 1} />
      ))}
      <Innkeeper />
      {shown.map((patron, i) => (
        <Patron
          key={patron.id}
          patron={patron}
          seat={SEATS[i]}
          hovered={hovered === patron.id}
          onHover={setHovered}
        />
      ))}
      <Sparkles
        count={30}
        scale={[10, 3, 6]}
        position={[0, 2.2, 0]}
        size={2}
        speed={0.2}
        color="#ffd38a"
        opacity={0.6}
      />
      <OrbitControls
        makeDefault
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        minDistance={6}
        maxDistance={14}
        minPolarAngle={0.5}
        maxPolarAngle={1.25}
        minAzimuthAngle={-0.8}
        maxAzimuthAngle={0.8}
        target={[0, 0.9, 0]}
      />
    </>
  )
}

/** Plancher, murs à colombages, cheminée, comptoir, tonneaux et lanternes. */
function Hall() {
  const planks = useMemo(() => {
    const random = seeded(9)
    return Array.from({ length: 14 }, (_, i) => ({
      key: i,
      x: -6.5 + i,
      color: random() > 0.5 ? '#9a6440' : '#8a5636',
    }))
  }, [])
  return (
    <group>
      {planks.map((plank) => (
        <RBox
          key={plank.key}
          args={[0.96, 0.16, 10]}
          receiveShadow
          position={[plank.x, -0.08, 0.5]}
        >
          <Mat color={plank.color} />
        </RBox>
      ))}
      {/* Mur du fond : soubassement de bois, enduit clair et poutres. */}
      <RBox args={[14, 1.4, 0.4]} receiveShadow position={[0, 0.7, -4.2]}>
        <Mat color="#7a4a2e" />
      </RBox>
      <RBox args={[14, 3.6, 0.36]} receiveShadow position={[0, 3.2, -4.25]}>
        <Mat color="#efdcbc" />
      </RBox>
      {[-5.5, -2.8, 2.8, 5.5].map((x) => (
        <RBox key={x} args={[0.3, 5, 0.3]} castShadow position={[x, 2.5, -3.95]}>
          <Mat color={PALETTE.woodDark} />
        </RBox>
      ))}
      <RBox args={[14, 0.3, 0.32]} position={[0, 1.45, -3.95]}>
        <Mat color={PALETTE.woodDark} />
      </RBox>
      {[-7, 7].map((x) => (
        <RBox key={x} args={[0.4, 5, 10]} receiveShadow position={[x, 2.4, 0.5]}>
          <Mat color="#e2cba5" />
        </RBox>
      ))}
      {/* Enseigne de la taverne. */}
      <group position={[0, 3.6, -3.95]}>
        <mesh castShadow rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.55, 0.55, 0.12, 40]} />
          <Mat color={PALETTE.wood} />
          <Ink thickness={0.03} />
        </mesh>
        <Tankard position={[0, -0.22, 0.1]} scale={2.2} />
      </group>
      <Fireplace />
      <Bar />
      {[
        [-2.6, 0.2],
        [3.1, 0.1],
      ].map(([x, z]) => (
        <Lantern key={x} position={[x, 3.6, z]} />
      ))}
    </group>
  )
}

/** Cheminée de pierre, à gauche, avec son feu et ses bûches. */
function Fireplace() {
  return (
    <group position={[-4.6, 0, -3.5]}>
      <RBox args={[2.4, 2.2, 1]} castShadow receiveShadow position={[0, 1.1, 0]}>
        <Mat color="#b9b2a6" />
        <Ink thickness={0.03} />
      </RBox>
      <RBox args={[1.4, 1.1, 0.3]} position={[0, 0.6, 0.38]}>
        <meshBasicMaterial color="#1c0c06" />
      </RBox>
      <RBox args={[2.7, 0.22, 1.2]} castShadow position={[0, 2.25, 0.05]}>
        <Mat color={PALETTE.woodDark} />
      </RBox>
      <RBox args={[1.4, 2.6, 0.8]} castShadow position={[0, 3.6, -0.1]}>
        <Mat color="#a9a298" />
      </RBox>
      {[-0.25, 0.25].map((x) => (
        <mesh key={x} castShadow position={[x, 0.15, 0.55]} rotation={[0, x * 2, Math.PI / 2]}>
          <cylinderGeometry args={[0.09, 0.09, 0.7, 12]} />
          <Mat color={PALETTE.woodDark} />
        </mesh>
      ))}
      <group position={[0, 0.18, 0.6]}>
        <Flame scale={1.5} intensity={9} distance={9} color="#ff9a3d" seed={3} />
      </group>
      <group position={[0, 4.9, -0.1]}>
        <Smoke />
      </group>
    </group>
  )
}

/** Comptoir du fond, à droite, avec tonneaux, bouteilles et chopes. */
function Bar() {
  const bottles = ['#4aa86a', '#c0463a', '#e0b04a', '#5a7ad0', '#4aa86a', '#a35ce0']
  return (
    <group position={[3, 0, -3]}>
      <RBox args={[5, 1.1, 0.8]} castShadow receiveShadow position={[0, 0.55, 0]}>
        <Mat color={PALETTE.wood} />
        <Ink thickness={0.03} />
      </RBox>
      <RBox args={[5.2, 0.12, 0.95]} castShadow position={[0, 1.14, 0]}>
        <Mat color="#e0a868" />
      </RBox>
      {[-1.5, 0.2, 1.6].map((x) => (
        <Tankard key={x} position={[x, 1.2, 0.15]} />
      ))}
      {/* Étagère et bouteilles. */}
      <RBox args={[3.6, 0.1, 0.4]} position={[0.4, 2.3, -0.9]}>
        <Mat color={PALETTE.woodDark} />
      </RBox>
      {bottles.map((color, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: bouteilles décoratives, fixes et ordonnées.
        <group key={i} position={[-1.1 + i * 0.6, 2.35, -0.9]}>
          <mesh castShadow position={[0, 0.2, 0]}>
            <cylinderGeometry args={[0.1, 0.12, 0.4, 14]} />
            <Mat color={color} />
          </mesh>
          <mesh position={[0, 0.48, 0]}>
            <cylinderGeometry args={[0.035, 0.05, 0.18, 10]} />
            <Mat color={color} />
          </mesh>
        </group>
      ))}
      {/* Tonneaux, couchés et debout. */}
      {[-2.8, -3.6].map((x, i) => (
        <Barrel key={x} position={[x, 0, 0.1 + i * 0.2]} />
      ))}
      <Barrel position={[-3.2, 0.95, 0.15]} lying />
    </group>
  )
}

function Barrel({
  position,
  lying = false,
}: {
  position: [number, number, number]
  lying?: boolean
}) {
  return (
    <group position={position} rotation={lying ? [0, 0, Math.PI / 2] : [0, 0, 0]}>
      <mesh castShadow receiveShadow position={lying ? [0, 0, 0] : [0, 0.45, 0]}>
        <cylinderGeometry args={[0.38, 0.38, 0.9, 24]} />
        <Mat color="#b0703e" />
        <Ink thickness={0.025} />
      </mesh>
      {[-0.25, 0.25].map((y) => (
        <mesh key={y} position={[0, (lying ? 0 : 0.45) + y, 0]}>
          <torusGeometry args={[0.39, 0.03, 8, 32]} />
          <Mat color={PALETTE.iron} />
        </mesh>
      ))}
    </group>
  )
}

/** Chope de bière mousseuse. */
function Tankard({ position, scale = 1 }: { position: [number, number, number]; scale?: number }) {
  return (
    <group position={position} scale={scale}>
      <mesh castShadow position={[0, 0.12, 0]}>
        <cylinderGeometry args={[0.09, 0.08, 0.24, 16]} />
        <Mat color="#c88a4a" />
      </mesh>
      <mesh position={[0, 0.25, 0]}>
        <sphereGeometry args={[0.095, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <Mat color="#fff8e6" />
      </mesh>
      <mesh position={[0.1, 0.12, 0]}>
        <torusGeometry args={[0.055, 0.015, 8, 16]} />
        <Mat color="#c88a4a" />
      </mesh>
    </group>
  )
}

/** Lanterne suspendue, qui se balance doucement. */
function Lantern({ position }: { position: [number, number, number] }) {
  const group = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (group.current)
      group.current.rotation.z = Math.sin(clock.elapsedTime * 1.2 + position[0]) * 0.06
  })
  return (
    <group ref={group} position={position}>
      <mesh position={[0, 0.5, 0]}>
        <cylinderGeometry args={[0.01, 0.01, 1, 6]} />
        <Mat color="#3a2a20" />
      </mesh>
      <mesh position={[0, -0.1, 0]}>
        <sphereGeometry args={[0.16, 16, 12]} />
        <meshBasicMaterial color="#ffd38a" toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.08, 0]}>
        <coneGeometry args={[0.22, 0.18, 6]} />
        <Mat color="#3a2a20" />
      </mesh>
      <pointLight color="#ffbf6a" intensity={3} distance={5} decay={1.6} position={[0, -0.2, 0]} />
    </group>
  )
}

/** Table ronde, avec bougie et chopes. */
function Table({ position, seed }: { position: [number, number, number]; seed: number }) {
  const random = useMemo(() => seeded(seed * 7), [seed])
  const mugs = useMemo(
    () =>
      Array.from({ length: 2 }, () => {
        const angle = random() * Math.PI * 2
        return [Math.cos(angle) * 0.35, 0.78, Math.sin(angle) * 0.35] as [number, number, number]
      }),
    [random],
  )
  return (
    <group position={position}>
      <mesh castShadow receiveShadow position={[0, 0.72, 0]}>
        <cylinderGeometry args={[0.65, 0.62, 0.1, 32]} />
        <Mat color="#c07a44" />
        <Ink thickness={0.025} />
      </mesh>
      <mesh castShadow position={[0, 0.36, 0]}>
        <cylinderGeometry args={[0.08, 0.12, 0.72, 12]} />
        <Mat color={PALETTE.woodDark} />
      </mesh>
      <mesh receiveShadow position={[0, 0.03, 0]}>
        <cylinderGeometry args={[0.3, 0.34, 0.06, 20]} />
        <Mat color={PALETTE.woodDark} />
      </mesh>
      {mugs.map((mug) => (
        <Tankard key={mug.join()} position={mug} />
      ))}
      <mesh position={[0, 0.85, 0]}>
        <cylinderGeometry args={[0.05, 0.05, 0.16, 12]} />
        <Mat color="#fff4dc" />
      </mesh>
      <mesh position={[0, 0.97, 0]}>
        <sphereGeometry args={[0.04, 10, 8]} />
        <meshBasicMaterial color="#ffcf6a" toneMapped={false} />
      </mesh>
      {/* Tabourets. */}
      {STOOLS.map((angle) => (
        <group key={angle} position={[Math.sin(angle) * 0.95, 0, -Math.cos(angle) * 0.95]}>
          <mesh castShadow position={[0, 0.38, 0]}>
            <cylinderGeometry args={[0.22, 0.2, 0.08, 18]} />
            <Mat color={PALETTE.wood} />
          </mesh>
          <mesh position={[0, 0.17, 0]}>
            <cylinderGeometry args={[0.05, 0.07, 0.34, 8]} />
            <Mat color={PALETTE.woodDark} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

/** Aubergiste derrière le comptoir : il essuie une chope. */
function Innkeeper() {
  const arm = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (arm.current) arm.current.rotation.y = Math.sin(clock.elapsedTime * 4) * 0.5
  })
  return (
    <group position={[3.6, 0, -3.75]}>
      <Body tunic="#7a4a2e" skin="#f0b48a" hair="#8a8a8a" apron />
      <group ref={arm} position={[0.1, 1.2, 0.4]}>
        <Tankard position={[0.1, 0, 0]} />
      </group>
    </group>
  )
}

/** Corps de personnage, dans le style des héros du Donjon. */
function Body({
  tunic,
  skin,
  hair,
  hat,
  apron = false,
}: {
  tunic: string
  skin: string
  hair: string
  hat?: string
  apron?: boolean
}) {
  return (
    <group>
      <mesh castShadow position={[0, 0.46, 0]}>
        <capsuleGeometry args={[0.24, 0.26, 8, 20]} />
        <Mat color={tunic} />
        <Ink thickness={0.026} />
      </mesh>
      {apron && (
        <mesh position={[0, 0.42, 0.18]} scale={[1, 1.2, 0.3]}>
          <sphereGeometry args={[0.22, 16, 12]} />
          <Mat color="#f6efe0" />
        </mesh>
      )}
      <mesh castShadow position={[0, 1.02, 0]}>
        <sphereGeometry args={[0.3, 32, 24]} />
        <Mat color={skin} />
        <Ink thickness={0.026} />
      </mesh>
      {[-0.1, 0.1].map((x) => (
        <mesh key={x} position={[x, 1.0, 0.27]} scale={[1, 1.3, 0.6]}>
          <sphereGeometry args={[0.05, 12, 10]} />
          <meshBasicMaterial color="#1b1020" toneMapped={false} />
        </mesh>
      ))}
      <mesh position={[0, 0.9, 0.29]} scale={[1.6, 0.6, 0.6]}>
        <sphereGeometry args={[0.03, 10, 8]} />
        <meshBasicMaterial color="#e2685a" toneMapped={false} />
      </mesh>
      {/* Cheveux, ou chapeau pointu. */}
      <mesh castShadow position={[0, 1.1, -0.03]}>
        <sphereGeometry args={[0.31, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2.1]} />
        <Mat color={hair} />
      </mesh>
      {hat && (
        <group position={[0, 1.28, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.42, 0.42, 0.04, 28]} />
            <Mat color={hat} />
            <Ink thickness={0.02} />
          </mesh>
          <mesh castShadow position={[0, 0.25, 0]} rotation={[0, 0, 0.15]}>
            <coneGeometry args={[0.22, 0.5, 20]} />
            <Mat color={hat} />
            <Ink thickness={0.02} />
          </mesh>
        </group>
      )}
    </group>
  )
}

/**
 * Joueur présent, attablé ou au comptoir. Il se balance doucement, lève sa chope de temps à
 * autre, et sautille quand il parle ; sa bulle reste affichée quelques secondes.
 */
function Patron({
  patron,
  seat,
  hovered,
  onHover,
}: {
  patron: TavernPatron
  seat: Seat
  hovered: boolean
  onHover: (id: string | null) => void
}) {
  const look = useMemo(() => patronLook(patron.id, patron.me), [patron.id, patron.me])

  const body = useRef<Group>(null)
  const mug = useRef<Group>(null)
  const scale = useRef(0.01)
  const hop = useRef(-10)
  const [talking, setTalking] = useState(false)
  const saidId = patron.said?.id

  // Une nouvelle bulle à chaque nouveau message, effacée après quelques secondes.
  useEffect(() => {
    if (saidId === undefined) return
    setTalking(true)
    hop.current = performance.now() / 1000
    const timer = setTimeout(() => setTalking(false), 6000)
    return () => clearTimeout(timer)
  }, [saidId])

  useFrame(({ clock }, delta) => {
    const g = body.current
    if (!g) return
    const t = clock.elapsedTime + look.phase
    scale.current = MathUtils.damp(scale.current, hovered ? 1.08 : 1, 6, delta)
    g.scale.setScalar(scale.current)
    const since = performance.now() / 1000 - hop.current
    const jump = since < 0.6 ? Math.sin((since / 0.6) * Math.PI) * 0.35 : 0
    g.position.y = (seat.seated ? 0.3 : 0) + Math.abs(Math.sin(t * 1.5)) * 0.03 + jump
    g.rotation.z = Math.sin(t * 0.9) * 0.05
    if (mug.current) {
      // La chope monte vers la bouche toutes les dix secondes environ.
      const cycle = (t % 10) / 10
      const lift = cycle > 0.85 ? Math.sin(((cycle - 0.85) / 0.15) * Math.PI) : 0
      mug.current.position.y = 0.55 + lift * 0.4
      mug.current.rotation.x = -lift * 0.9
    }
  })

  const [arrivals, setArrivals] = useState(0)
  useEffect(() => setArrivals(1), [])

  return (
    <group position={seat.position} rotation={[0, seat.rotation, 0]}>
      <group
        ref={body}
        scale={0.01}
        onPointerOver={(e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation()
          onHover(patron.id)
        }}
        onPointerOut={() => onHover(null)}
      >
        <Body tunic={look.tunic} skin={look.skin} hair={look.hair} hat={look.hat} />
        <group ref={mug} position={[0.3, 0.55, 0.2]}>
          <Tankard position={[0, 0, 0]} scale={0.9} />
        </group>
        {patron.me && (
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.28, 0]}>
            <ringGeometry args={[0.4, 0.48, 32]} />
            <meshBasicMaterial color="#7aa7ff" transparent opacity={0.85} toneMapped={false} />
          </mesh>
        )}
      </group>
      <Burst trigger={arrivals} color={patron.me ? '#7aa7ff' : PALETTE.gold} radius={0.7} />
      <SceneLabel
        text={patron.me ? `${patron.name} (vous)` : patron.name}
        selected={patron.me}
        visible={hovered || (!talking && patron.me)}
        position={[0, seat.seated ? 2.05 : 1.75, 0]}
      />
      <SceneLabel
        text={patron.said ? `${patron.name} : ${patron.said.body}` : ''}
        variant="bubble"
        visible={talking}
        position={[0, seat.seated ? 2.05 : 1.75, 0]}
      />
    </group>
  )
}
