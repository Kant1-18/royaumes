'use client'
import { Billboard, OrbitControls, Sparkles } from '@react-three/drei'
import { type ThreeEvent, useFrame, useThree } from '@react-three/fiber'
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Color,
  type Group,
  type InstancedMesh,
  MathUtils,
  Matrix4,
  type Mesh,
  type MeshStandardMaterial,
  Vector3,
} from 'three'
import { Burst, Flame, FloatingText, Ink, Mat, PALETTE, RBox, roundedGeometry, seeded } from './kit'
import { Stage } from './stage'

/**
 * Salle du donjon en 3D : héros face aux monstres, torches, porte de la salle suivante.
 * La scène reçoit une description déjà filtrée par le serveur et ne fait que l'illustrer.
 */
export interface SceneFighter {
  id: string
  /** hero, companion, ou le type du monstre (goblin, skeleton, troll). */
  kind: string
  hp: number
  maxHp: number
  /** Héros incarné par le joueur qui regarde. */
  me?: boolean
  /** Héros dont c'est le tour d'ouvrir la porte. */
  turn?: boolean
}

export interface SceneEffect {
  kind: 'damage' | 'heal'
  source: string
  target: string
  amount: number
}

export interface DungeonSceneProps {
  phase: 'lobby' | 'exploring' | 'combat' | 'won' | 'lost'
  /** Indice de la salle courante : son changement déclenche l'ouverture de la porte. */
  room: number
  roomKind?: 'empty' | 'treasure' | 'monsters' | null
  heroes: SceneFighter[]
  monsters: SceneFighter[]
  /** Dernière manche résolue : ses effets sont rejoués (fente, coup, soin). */
  lastRound?: { round: number; effects: SceneEffect[] } | null
  /** Clic sur un monstre debout, lorsque le joueur peut attaquer. */
  onPickMonster?: (id: string) => void
  overlay?: ReactNode
  top?: ReactNode
  className?: string
}

export function DungeonScene(props: DungeonSceneProps) {
  return (
    <Stage
      label="Vue en trois dimensions de la salle du donjon"
      camera={{ position: [0, 3.8, 7.6], fov: 42 }}
      tone="dungeon"
      overlay={props.overlay}
      top={props.top}
      className={props.className}
    >
      <DungeonWorld {...props} />
    </Stage>
  )
}

/**
 * Position de chaque combattant. En combat, les deux camps se font face de part et d'autre
 * de la salle, vus de profil ; le reste du temps, les héros se tiennent au centre.
 */
function layout(
  heroes: SceneFighter[],
  monsters: SceneFighter[],
  phase: DungeonSceneProps['phase'],
) {
  const positions = new Map<string, Vector3>()
  const spread = (count: number, gap: number) => (i: number) => (i - (count - 1) / 2) * gap
  if (phase === 'combat') {
    const heroZ = spread(heroes.length, 1.25)
    heroes.forEach((hero, i) => {
      positions.set(hero.id, new Vector3(-2.3 - (i % 2) * 0.5, 0, heroZ(i) + 0.4))
    })
    const monsterZ = spread(monsters.length, 1.6)
    monsters.forEach((monster, i) => {
      const troll = monster.kind === 'troll'
      positions.set(
        monster.id,
        new Vector3(troll ? 2.6 : 2.2 + (i % 2) * 0.5, 0, monsterZ(i) + 0.2),
      )
    })
    return positions
  }
  const heroX = spread(heroes.length, 1.5)
  heroes.forEach((hero, i) => {
    positions.set(hero.id, new Vector3(heroX(i), 0, 1.2))
  })
  return positions
}

/** Orientation des combattants : vers la caméra au salon, vers la porte ou vers l'ennemi ensuite. */
function facingOf(phase: DungeonSceneProps['phase'], side: 'hero' | 'monster') {
  if (phase === 'combat') return side === 'hero' ? Math.PI / 2 : -Math.PI / 2
  if (phase === 'exploring') return Math.PI
  return 0
}

/** Délai, en secondes, entre deux effets rejoués d'une même manche. */
const CUE_GAP = 0.55

function DungeonWorld({
  phase,
  room,
  roomKind,
  heroes,
  monsters,
  lastRound,
  onPickMonster,
}: DungeonSceneProps) {
  const positions = useMemo(() => layout(heroes, monsters, phase), [heroes, monsters, phase])
  const fighting = phase === 'combat'

  // Instant de la dernière manche rejouée, dans l'horloge de la scène.
  const clock = useThree((state) => state.clock)
  const [roundStart, setRoundStart] = useState<{ round: number; at: number } | null>(null)
  const firstRound = useRef(lastRound?.round)
  useEffect(() => {
    // La manche déjà résolue à l'ouverture de la page n'est pas rejouée.
    if (!lastRound || lastRound.round === firstRound.current) return
    setRoundStart({ round: lastRound.round, at: clock.elapsedTime })
  }, [lastRound, clock])
  const cues = roundStart && lastRound?.round === roundStart.round ? lastRound.effects : []

  return (
    <>
      <color attach="background" args={['#15111f']} />
      <fog attach="fog" args={['#15111f', 10, 24]} />
      <ambientLight intensity={0.45} color="#c9c2ff" />
      <pointLight position={[0, 3.5, 5]} intensity={5} distance={13} color="#ffd2a8" />
      <hemisphereLight args={['#d9d2ff', '#241a30', 0.7]} />
      <directionalLight
        position={[3, 8, 6]}
        intensity={phase === 'lost' ? 0.4 : 1}
        color={phase === 'lost' ? '#ff6b6b' : '#fff0dc'}
        castShadow
        shadow-mapSize={[1024, 1024]}
      />
      {phase === 'won' && (
        <pointLight position={[0, 3, 0]} intensity={18} color={PALETTE.gold} distance={12} />
      )}

      <Room room={room} open={phase !== 'lobby'} />
      {roomKind === 'treasure' && phase === 'exploring' && <Chest />}
      {roomKind === 'empty' && phase === 'exploring' && (
        <Sparkles
          count={40}
          scale={[8, 3, 6]}
          position={[0, 1.5, 0]}
          size={2}
          speed={0.15}
          color="#c8b8a0"
          opacity={0.5}
        />
      )}

      {heroes.map((hero, i) => (
        <Fighter
          key={hero.id}
          fighter={hero}
          position={positions.get(hero.id) ?? new Vector3()}
          facing={facingOf(phase, 'hero')}
          seed={i}
          cues={cues}
          cueStart={roundStart?.at ?? 0}
          positions={positions}
        />
      ))}
      {fighting &&
        monsters.map((monster, i) => (
          <Fighter
            key={monster.id}
            fighter={monster}
            position={positions.get(monster.id) ?? new Vector3()}
            facing={facingOf(phase, 'monster')}
            seed={i + 10}
            cues={cues}
            cueStart={roundStart?.at ?? 0}
            positions={positions}
            onPick={monster.hp > 0 ? onPickMonster : undefined}
          />
        ))}

      {/* Chiffres flottants des dégâts et des soins de la dernière manche. */}
      {cues.map((effect, i) => {
        const at = positions.get(effect.target)
        if (!at) return null
        return (
          <FloatingText
            key={`${roundStart?.round}-${effect.kind}-${effect.source}-${effect.target}`}
            text={`${effect.kind === 'damage' ? '-' : '+'}${effect.amount}`}
            color={effect.kind === 'damage' ? '#ff8a6a' : '#8be0a5'}
            start={(roundStart?.at ?? 0) + i * CUE_GAP + 0.25}
            position={[at.x, 2.2, at.z]}
          />
        )
      })}

      {phase === 'won' && (
        <Sparkles
          count={120}
          scale={[8, 4, 6]}
          position={[0, 2, 0]}
          size={6}
          speed={0.8}
          color={PALETTE.gold}
        />
      )}

      <OrbitControls
        makeDefault
        enablePan={false}
        enableDamping
        minDistance={6}
        maxDistance={13}
        minPolarAngle={0.6}
        maxPolarAngle={1.35}
        minAzimuthAngle={-0.7}
        maxAzimuthAngle={0.7}
        target={[0, 0.9, 0]}
      />
    </>
  )
}

// ---------------------------------------------------------------------------
// Salle
// ---------------------------------------------------------------------------

/** Sol dallé, murs, piliers, torches et double porte qui s'ouvre à chaque nouvelle salle. */
function Room({ room, open }: { room: number; open: boolean }) {
  // Dalles du sol : une seule géométrie arrondie, instanciée, avec une teinte par dalle.
  const floor = useRef<InstancedMesh>(null)
  const tiles = useMemo(() => {
    const random = seeded(11)
    const result: { x: number; y: number; z: number; color: Color }[] = []
    const light = new Color('#a9a3bf')
    const dark = new Color('#847d9c')
    for (let x = -5; x <= 5; x++) {
      for (let z = -4; z <= 4; z++) {
        result.push({ x, y: -0.1 + random() * 0.04, z, color: dark.clone().lerp(light, random()) })
      }
    }
    return result
  }, [])
  useLayoutEffect(() => {
    const mesh = floor.current
    if (!mesh) return
    const matrix = new Matrix4()
    tiles.forEach((tile, i) => {
      mesh.setMatrixAt(i, matrix.makeTranslation(tile.x, tile.y, tile.z))
      mesh.setColorAt(i, tile.color)
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [tiles])

  // Ouverture de la porte : rejouée à chaque changement de salle.
  const left = useRef<Group>(null)
  const right = useRef<Group>(null)
  const swing = useRef(0)
  const previous = useRef(room)
  useEffect(() => {
    if (room !== previous.current) swing.current = 1
    previous.current = room
  }, [room])
  useFrame((_, delta) => {
    swing.current = Math.max(0, swing.current - delta * 0.45)
    // La porte s'ouvre en grand pendant la transition, puis reste entrouverte une fois entrés.
    const target = swing.current > 0 ? Math.sin(swing.current * Math.PI) * 1.4 : open ? 0.25 : 0
    if (left.current)
      left.current.rotation.y = MathUtils.damp(left.current.rotation.y, -target, 6, delta)
    if (right.current)
      right.current.rotation.y = MathUtils.damp(right.current.rotation.y, target, 6, delta)
  })

  return (
    <group>
      <instancedMesh
        ref={floor}
        args={[roundedGeometry(0.94, 0.22, 0.94), undefined, tiles.length]}
        receiveShadow
      >
        <Mat color="#ffffff" />
      </instancedMesh>
      {/* Mur du fond et murs latéraux. */}
      <RBox args={[11, 4.4, 0.4]} receiveShadow position={[0, 2, -4.6]}>
        <Mat color="#5b5276" />
      </RBox>
      {[-5.6, 5.6].map((x) => (
        <RBox args={[0.4, 4.4, 8.6]} key={x} receiveShadow position={[x, 2, -0.5]}>
          <Mat color="#4e4668" />
        </RBox>
      ))}
      {/* Piliers. */}
      {[-3.6, 3.6].map((x) => (
        <group key={x} position={[x, 0, -3.6]}>
          <mesh castShadow position={[0, 1.8, 0]}>
            <cylinderGeometry args={[0.32, 0.38, 3.6, 24]} />
            <Mat color="#b7b0cc" />
            <Ink thickness={0.026} />
          </mesh>
          <RBox args={[0.9, 0.2, 0.9]} position={[0, 3.65, 0]}>
            <Mat color="#968fb0" />
          </RBox>
        </group>
      ))}
      {/* Torches murales. */}
      {[-2.2, 2.2].map((x, i) => (
        <group key={x} position={[x, 2.1, -4.3]}>
          <mesh rotation={[0.4, 0, 0]} position={[0, -0.15, 0.1]}>
            <cylinderGeometry args={[0.05, 0.04, 0.45, 24]} />
            <Mat color={PALETTE.woodDark} />
          </mesh>
          <group position={[0, 0.08, 0.2]}>
            <Flame intensity={4} distance={7} seed={i + 1} />
          </group>
        </group>
      ))}
      {/* Encadrement et double porte. */}
      <RBox args={[2.2, 2.8, 0.1]} position={[0, 1.4, -4.38]}>
        <meshBasicMaterial color="#050303" />
      </RBox>
      <RBox args={[2.5, 0.3, 0.3]} castShadow position={[0, 2.9, -4.3]}>
        <Mat color="#b7b0cc" />
        <Ink thickness={0.026} />
      </RBox>
      <group ref={left} position={[-1, 0, -4.25]}>
        <RBox args={[1, 2.7, 0.12]} castShadow position={[0.5, 1.35, 0]}>
          <Mat color="#b0703f" />
          <Ink thickness={0.026} />
        </RBox>
        <mesh position={[0.8, 1.3, 0.08]}>
          <torusGeometry args={[0.1, 0.02, 10, 32]} />
          <Mat color={PALETTE.iron} metalness={0.7} />
        </mesh>
      </group>
      <group ref={right} position={[1, 0, -4.25]}>
        <RBox args={[1, 2.7, 0.12]} castShadow position={[-0.5, 1.35, 0]}>
          <Mat color="#b0703f" />
          <Ink thickness={0.026} />
        </RBox>
        <mesh position={[-0.8, 1.3, 0.08]}>
          <torusGeometry args={[0.1, 0.02, 10, 32]} />
          <Mat color={PALETTE.iron} metalness={0.7} />
        </mesh>
      </group>
      {/* Lueur derrière la porte. */}
      <pointLight position={[0, 1.4, -5.2]} intensity={open ? 3 : 0} color="#7aa7ff" distance={5} />
    </group>
  )
}

/** Coffre au trésor ouvert, qui déborde d'or. */
function Chest() {
  const lid = useRef<Group>(null)
  useFrame((_, delta) => {
    if (lid.current) lid.current.rotation.x = MathUtils.damp(lid.current.rotation.x, -1.1, 3, delta)
  })
  return (
    <group position={[0, 0, -1.6]}>
      <RBox args={[1, 0.6, 0.6]} castShadow position={[0, 0.3, 0]}>
        <Mat color={PALETTE.wood} />
      </RBox>
      <RBox args={[0.9, 0.08, 0.5]} position={[0, 0.62, 0]}>
        <Mat
          color={PALETTE.gold}
          emissive={PALETTE.gold}
          emissiveIntensity={0.9}
          metalness={0.8}
          roughness={0.3}
        />
      </RBox>
      <group ref={lid} position={[0, 0.6, -0.3]}>
        <RBox args={[1.02, 0.24, 0.62]} castShadow position={[0, 0.12, 0.3]}>
          <Mat color={PALETTE.woodDark} />
        </RBox>
      </group>
      <pointLight position={[0, 1, 0]} intensity={6} color={PALETTE.gold} distance={4} />
      <Sparkles
        count={30}
        scale={[1.2, 1.4, 1]}
        position={[0, 1.1, 0]}
        size={5}
        speed={0.6}
        color={PALETTE.gold}
      />
    </group>
  )
}

// ---------------------------------------------------------------------------
// Combattants
// ---------------------------------------------------------------------------

/**
 * Combattant animé : respiration au repos, fente vers sa cible, éclair rouge lorsqu'il est
 * touché, anneau vert lorsqu'il est soigné, chute lorsqu'il tombe.
 */
function Fighter({
  fighter,
  position,
  facing,
  seed,
  cues,
  cueStart,
  positions,
  onPick,
}: {
  fighter: SceneFighter
  position: Vector3
  facing: number
  seed: number
  cues: SceneEffect[]
  cueStart: number
  positions: Map<string, Vector3>
  onPick?: (id: string) => void
}) {
  const root = useRef<Group>(null)
  const body = useRef<Group>(null)
  const [hover, setHover] = useState(false)
  const down = fighter.hp <= 0
  const [heals, setHeals] = useState(0)

  // Effets de la manche qui concernent ce combattant.
  const mine = useMemo(
    () =>
      cues
        .map((effect, index) => ({ effect, at: index * CUE_GAP }))
        .filter(({ effect }) => effect.source === fighter.id || effect.target === fighter.id),
    [cues, fighter.id],
  )
  useEffect(() => {
    if (mine.some(({ effect }) => effect.kind === 'heal' && effect.target === fighter.id))
      setHeals((n) => n + 1)
  }, [mine, fighter.id])

  useEffect(() => {
    if (!onPick) return
    document.body.style.cursor = hover ? 'pointer' : ''
    return () => {
      document.body.style.cursor = ''
    }
  }, [hover, onPick])

  const scratch = useMemo(() => new Vector3(), [])
  useFrame(({ clock }, delta) => {
    const g = root.current
    const b = body.current
    if (!g || !b) return
    const t = clock.elapsedTime
    const since = t - cueStart

    // Fente vers la cible, et recul lorsqu'il est touché.
    let lunge = 0
    let flash = 0
    scratch.set(0, 0, 0)
    for (const { effect, at } of mine) {
      const local = since - at
      if (local < 0 || local > 0.8) continue
      if (effect.source === fighter.id && effect.kind === 'damage') {
        const target = positions.get(effect.target)
        if (target) {
          lunge = Math.sin(Math.min(1, local / 0.5) * Math.PI)
          scratch
            .copy(target)
            .sub(position)
            .setY(0)
            .normalize()
            .multiplyScalar(lunge * 0.9)
        }
      }
      if (effect.target === fighter.id && effect.kind === 'damage' && local > 0.2) {
        flash = Math.max(flash, 1 - (local - 0.2) / 0.6)
      }
    }
    const shake = flash > 0 ? Math.sin(t * 60) * 0.06 * flash : 0
    g.position.x = MathUtils.damp(g.position.x, position.x + scratch.x + shake, 10, delta)
    g.position.z = MathUtils.damp(g.position.z, position.z + scratch.z, 10, delta)

    // Respiration au repos, chute une fois à terre.
    b.position.y = down
      ? MathUtils.damp(b.position.y, 0.05, 4, delta)
      : Math.sin(t * 2 + seed) * 0.04 + (hover ? 0.12 : 0)
    b.rotation.x = MathUtils.damp(b.rotation.x, down ? -Math.PI / 2.1 : 0, 3, delta)
    b.traverse((child) => {
      const material = (child as Mesh).material as MeshStandardMaterial | undefined
      if (material && 'emissive' in material && child.userData.flashable !== false) {
        material.emissive.setRGB(flash * 1.2 + (hover ? 0.15 : 0), hover ? 0.05 : 0, 0)
      }
    })
  })

  const isMonster = fighter.kind !== 'hero' && fighter.kind !== 'companion'
  return (
    <group ref={root} position={position.toArray()}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: groupe three.js, pas un élément HTML ; la même action existe en 2D. */}
      <group
        rotation={[0, facing, 0]}
        onPointerOver={(e: ThreeEvent<PointerEvent>) => {
          if (!onPick) return
          e.stopPropagation()
          setHover(true)
        }}
        onPointerOut={() => setHover(false)}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          if (!onPick) return
          e.stopPropagation()
          onPick(fighter.id)
        }}
      >
        <group ref={body}>
          <FighterModel kind={fighter.kind} me={fighter.me} />
        </group>
      </group>
      {/* Repères au sol : héros du joueur, tour de l'exploration, cible survolée. */}
      {(fighter.me || fighter.turn || hover) && !down && (
        <GroundRing color={hover ? '#ff6b6b' : fighter.turn ? PALETTE.gold : '#7aa7ff'} />
      )}
      <Burst trigger={heals} color="#6cc28a" radius={1.2} />
      {!down && (
        <HpBar
          ratio={fighter.maxHp > 0 ? fighter.hp / fighter.maxHp : 0}
          monster={isMonster}
          height={fighter.kind === 'troll' ? 2.6 : 1.75}
        />
      )}
    </group>
  )
}

/** Anneau lumineux qui tourne sous les pieds d'un combattant. */
function GroundRing({ color }: { color: string }) {
  const ring = useRef<Mesh>(null)
  useFrame(({ clock }) => {
    if (ring.current) ring.current.rotation.z = clock.elapsedTime * 1.2
  })
  return (
    <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
      <ringGeometry args={[0.55, 0.66, 32, 1, 0, Math.PI * 1.7]} />
      <meshBasicMaterial color={color} transparent opacity={0.9} toneMapped={false} />
    </mesh>
  )
}

/** Barre de vie flottante, toujours tournée vers la caméra. */
function HpBar({ ratio, monster, height }: { ratio: number; monster: boolean; height: number }) {
  const fill = useRef<Mesh>(null)
  useFrame((_, delta) => {
    if (!fill.current) return
    const r = Math.max(0.001, Math.min(1, ratio))
    fill.current.scale.x = MathUtils.damp(fill.current.scale.x, r, 6, delta)
    fill.current.position.x = (fill.current.scale.x - 1) * 0.45
  })
  return (
    <Billboard position={[0, height, 0]}>
      <mesh>
        <planeGeometry args={[0.96, 0.12]} />
        <meshBasicMaterial color="#0b0807" transparent opacity={0.8} />
      </mesh>
      <mesh ref={fill} position={[0, 0, 0.001]}>
        <planeGeometry args={[0.9, 0.07]} />
        <meshBasicMaterial
          color={monster ? '#e0565b' : ratio < 0.35 ? '#ef7a54' : '#6cc28a'}
          toneMapped={false}
        />
      </mesh>
    </Billboard>
  )
}

/** Modèle de chaque sorte de combattant : proportions rondes, grosse tête, contours encrés. */
function FighterModel({ kind, me }: { kind: string; me?: boolean }) {
  if (kind === 'goblin') return <Goblin />
  if (kind === 'skeleton') return <Skeleton />
  if (kind === 'troll') return <Troll />
  return <Hero companion={kind === 'companion'} me={me} />
}

/** Paire d'yeux : de petites billes sombres avec un reflet, qui ne clignotent pas au coup. */
function Eyes({
  y,
  z,
  gap,
  color = '#1b1020',
  size = 0.055,
}: {
  y: number
  z: number
  gap: number
  color?: string
  size?: number
}) {
  return (
    <>
      {[-gap, gap].map((x) => (
        <group key={x} position={[x, y, z]}>
          <mesh userData={{ flashable: false }} scale={[1, 1.3, 0.6]}>
            <sphereGeometry args={[size, 16, 12]} />
            <meshBasicMaterial color={color} toneMapped={false} />
          </mesh>
          <mesh position={[size * 0.3, size * 0.45, size * 0.4]} userData={{ flashable: false }}>
            <sphereGeometry args={[size * 0.32, 8, 6]} />
            <meshBasicMaterial color="#ffffff" toneMapped={false} />
          </mesh>
        </group>
      ))}
    </>
  )
}

function Hero({ companion, me }: { companion: boolean; me?: boolean }) {
  const tunic = companion ? '#2fbfa8' : me ? '#3d7cf0' : '#a35ce0'
  const cape = companion ? '#1f8a7a' : '#e2463f'
  return (
    <group>
      {/* Pieds et corps. */}
      {[-0.12, 0.12].map((x) => (
        <mesh key={x} castShadow position={[x, 0.09, 0.04]} scale={[1, 0.7, 1.3]}>
          <sphereGeometry args={[0.11, 16, 12]} />
          <Mat color="#6b3f2a" />
        </mesh>
      ))}
      <mesh castShadow position={[0, 0.46, 0]}>
        <capsuleGeometry args={[0.24, 0.26, 8, 20]} />
        <Mat color={tunic} />
        <Ink thickness={0.026} />
      </mesh>
      <mesh position={[0, 0.36, 0]}>
        <torusGeometry args={[0.245, 0.04, 8, 32]} />
        <Mat color="#7a4a2a" />
      </mesh>
      <mesh castShadow position={[0, 0.5, -0.2]} rotation={[0.18, 0, 0]} scale={[1, 1, 0.25]}>
        <sphereGeometry args={[0.3, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.7]} />
        <Mat color={cape} />
      </mesh>
      {/* Tête, yeux et casque. */}
      <mesh castShadow position={[0, 1.02, 0]}>
        <sphereGeometry args={[0.3, 32, 24]} />
        <Mat color="#ffd2ae" />
        <Ink thickness={0.026} />
      </mesh>
      <Eyes y={1.0} z={0.26} gap={0.1} />
      <mesh castShadow position={[0, 1.08, 0]}>
        <sphereGeometry args={[0.32, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <Mat color={companion ? '#c9f2ea' : '#dfe6ef'} metalness={0.6} />
        <Ink thickness={0.026} />
      </mesh>
      <mesh position={[0, 1.42, 0]}>
        <sphereGeometry args={[0.06, 12, 8]} />
        <Mat
          color={companion ? '#7af0e0' : PALETTE.gold}
          emissive={companion ? '#7af0e0' : PALETTE.gold}
          emissiveIntensity={0.4}
        />
      </mesh>
      {/* Épée et bouclier. */}
      <group position={[0.34, 0.5, 0.12]} rotation={[0.35, 0, -0.15]}>
        <RBox args={[0.08, 0.6, 0.03]} castShadow position={[0, 0.34, 0]}>
          <Mat color="#eef3fa" metalness={0.8} />
          <Ink thickness={0.016} />
        </RBox>
        <RBox args={[0.24, 0.06, 0.06]}>
          <Mat color={PALETTE.gold} metalness={0.7} />
        </RBox>
      </group>
      <mesh castShadow position={[-0.32, 0.5, 0.12]} rotation={[Math.PI / 2, 0, -0.3]}>
        <cylinderGeometry args={[0.22, 0.22, 0.06, 32]} />
        <Mat color={companion ? '#2fbfa8' : '#e2463f'} />
        <Ink thickness={0.016} />
      </mesh>
    </group>
  )
}

function Goblin() {
  return (
    <group scale={0.9}>
      {[-0.11, 0.11].map((x) => (
        <mesh key={x} castShadow position={[x, 0.08, 0.04]} scale={[1, 0.7, 1.3]}>
          <sphereGeometry args={[0.1, 16, 12]} />
          <Mat color="#4f7a2a" />
        </mesh>
      ))}
      <mesh castShadow position={[0, 0.36, 0]}>
        <sphereGeometry args={[0.27, 24, 18]} />
        <Mat color="#8fcf4a" />
        <Ink thickness={0.026} />
      </mesh>
      <mesh position={[0, 0.3, 0.02]}>
        <torusGeometry args={[0.25, 0.05, 8, 32]} />
        <Mat color="#7a4a2a" />
      </mesh>
      <mesh castShadow position={[0, 0.82, 0.02]}>
        <sphereGeometry args={[0.3, 32, 24]} />
        <Mat color="#a2dc5a" />
        <Ink thickness={0.026} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          castShadow
          position={[side * 0.34, 0.9, 0]}
          rotation={[0, 0, side * -1.25]}
        >
          <coneGeometry args={[0.08, 0.38, 16]} />
          <Mat color="#a2dc5a" />
          <Ink thickness={0.016} />
        </mesh>
      ))}
      <mesh position={[0, 0.78, 0.3]}>
        <sphereGeometry args={[0.06, 12, 8]} />
        <Mat color="#7fc23f" />
      </mesh>
      <Eyes y={0.88} z={0.26} gap={0.11} color="#ffcf2e" size={0.06} />
      <group position={[0.32, 0.38, 0.16]} rotation={[0.7, 0, 0]}>
        <mesh castShadow position={[0, 0.18, 0]}>
          <coneGeometry args={[0.05, 0.34, 12]} />
          <Mat color="#dfe6ef" metalness={0.7} />
        </mesh>
      </group>
    </group>
  )
}

function Skeleton() {
  return (
    <group>
      {[-0.1, 0.1].map((x) => (
        <mesh key={x} castShadow position={[x, 0.24, 0]}>
          <capsuleGeometry args={[0.035, 0.36, 4, 10]} />
          <Mat color="#f2ecdc" />
        </mesh>
      ))}
      <mesh castShadow position={[0, 0.66, 0]}>
        <capsuleGeometry args={[0.17, 0.22, 8, 16]} />
        <Mat color="#ece4d0" />
        <Ink thickness={0.026} />
      </mesh>
      {[0, 1, 2].map((i) => (
        <mesh key={i} position={[0, 0.58 + i * 0.1, 0]}>
          <torusGeometry args={[0.175, 0.022, 8, 32]} />
          <Mat color="#cfc5ae" />
        </mesh>
      ))}
      <mesh castShadow position={[0, 1.1, 0]}>
        <sphereGeometry args={[0.28, 32, 24]} />
        <Mat color="#fbf6ea" />
        <Ink thickness={0.026} />
      </mesh>
      <RBox args={[0.3, 0.1, 0.2]} position={[0, 0.9, 0.08]}>
        <Mat color="#ece4d0" />
      </RBox>
      <Eyes y={1.1} z={0.23} gap={0.1} color="#5ee8ff" size={0.065} />
      <group position={[0.3, 0.66, 0.1]} rotation={[0.4, 0, -0.2]}>
        <RBox args={[0.07, 0.6, 0.03]} castShadow position={[0, 0.3, 0]}>
          <Mat color="#b8c0cc" metalness={0.6} />
          <Ink thickness={0.016} />
        </RBox>
      </group>
    </group>
  )
}

function Troll() {
  return (
    <group scale={1.5}>
      {[-0.18, 0.18].map((x) => (
        <mesh key={x} castShadow position={[x, 0.14, 0.02]} scale={[1, 0.8, 1.2]}>
          <sphereGeometry args={[0.16, 16, 12]} />
          <Mat color="#5f7d4c" />
        </mesh>
      ))}
      <mesh castShadow position={[0, 0.66, 0]} scale={[1, 0.95, 0.85]}>
        <sphereGeometry args={[0.52, 32, 24]} />
        <Mat color="#8aa86a" />
        <Ink thickness={0.026} />
      </mesh>
      <mesh position={[0, 0.5, 0.06]} scale={[1, 0.5, 0.86]}>
        <sphereGeometry args={[0.5, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
        <Mat color="#7a4a2a" />
      </mesh>
      <mesh castShadow position={[0, 1.22, 0.1]}>
        <sphereGeometry args={[0.27, 32, 24]} />
        <Mat color="#9cbb7a" />
        <Ink thickness={0.026} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * 0.11, 1.08, 0.33]} rotation={[-0.5, 0, 0]}>
          <coneGeometry args={[0.04, 0.13, 12]} />
          <Mat color="#fffbef" />
        </mesh>
      ))}
      <Eyes y={1.26} z={0.33} gap={0.09} color="#ff4d3d" size={0.045} />
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          castShadow
          position={[side * 0.55, 0.7, 0.05]}
          rotation={[0, 0, side * 0.3]}
        >
          <capsuleGeometry args={[0.11, 0.36, 6, 14]} />
          <Mat color="#8aa86a" />
          <Ink thickness={0.016} />
        </mesh>
      ))}
      <group position={[0.62, 0.42, 0.25]} rotation={[0.9, 0, -0.2]}>
        <mesh castShadow position={[0, 0.3, 0]}>
          <cylinderGeometry args={[0.05, 0.11, 0.8, 16]} />
          <Mat color={PALETTE.woodDark} />
        </mesh>
        <mesh castShadow position={[0, 0.74, 0]}>
          <sphereGeometry args={[0.18, 20, 14]} />
          <Mat color={PALETTE.wood} />
          <Ink thickness={0.016} />
        </mesh>
      </group>
    </group>
  )
}
