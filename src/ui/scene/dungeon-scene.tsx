'use client'
import { Billboard, OrbitControls, Sparkles } from '@react-three/drei'
import { type ThreeEvent, useFrame, useThree } from '@react-three/fiber'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { type Group, MathUtils, type Mesh, type MeshStandardMaterial, Vector3 } from 'three'
import { Burst, Flame, FloatingText, Mat, PALETTE, seeded } from './kit'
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
      <color attach="background" args={['#0b0807']} />
      <fog attach="fog" args={['#0b0807', 9, 22]} />
      <ambientLight intensity={0.55} color="#ffd9b0" />
      <pointLight position={[0, 3.5, 5]} intensity={10} distance={12} color="#ffb27a" />
      <hemisphereLight args={['#6b5a4a', '#120c08', 0.5]} />
      <directionalLight
        position={[3, 8, 6]}
        intensity={phase === 'lost' ? 0.3 : 0.9}
        color={phase === 'lost' ? '#ff6b6b' : '#ffe2c2'}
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
  const tiles = useMemo(() => {
    const random = seeded(11)
    const result: { key: string; position: [number, number, number]; color: string }[] = []
    for (let x = -5; x <= 5; x++) {
      for (let z = -4; z <= 4; z++) {
        const shade = 0.82 + random() * 0.18
        const c = Math.round(72 * shade)
        result.push({
          key: `${x},${z}`,
          position: [x, -0.1 + random() * 0.04, z],
          color: `rgb(${c + 8}, ${c}, ${c - 6})`,
        })
      }
    }
    return result
  }, [])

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
      {tiles.map((tile) => (
        <mesh key={tile.key} receiveShadow position={tile.position}>
          <boxGeometry args={[0.96, 0.2, 0.96]} />
          <Mat color={tile.color} />
        </mesh>
      ))}
      {/* Mur du fond et murs latéraux. */}
      <mesh receiveShadow position={[0, 2, -4.6]}>
        <boxGeometry args={[11, 4.4, 0.4]} />
        <Mat color="#3a302a" />
      </mesh>
      {[-5.6, 5.6].map((x) => (
        <mesh key={x} receiveShadow position={[x, 2, -0.5]}>
          <boxGeometry args={[0.4, 4.4, 8.6]} />
          <Mat color="#332a24" />
        </mesh>
      ))}
      {/* Piliers. */}
      {[-3.6, 3.6].map((x) => (
        <group key={x} position={[x, 0, -3.6]}>
          <mesh castShadow position={[0, 1.8, 0]}>
            <cylinderGeometry args={[0.32, 0.38, 3.6, 8]} />
            <Mat color="#5a4f47" />
          </mesh>
          <mesh position={[0, 3.65, 0]}>
            <boxGeometry args={[0.9, 0.2, 0.9]} />
            <Mat color="#4a403a" />
          </mesh>
        </group>
      ))}
      {/* Torches murales. */}
      {[-2.2, 2.2].map((x, i) => (
        <group key={x} position={[x, 2.1, -4.3]}>
          <mesh rotation={[0.4, 0, 0]} position={[0, -0.15, 0.1]}>
            <cylinderGeometry args={[0.05, 0.04, 0.45, 6]} />
            <Mat color={PALETTE.woodDark} />
          </mesh>
          <group position={[0, 0.08, 0.2]}>
            <Flame intensity={9} distance={9} seed={i + 1} />
          </group>
        </group>
      ))}
      {/* Encadrement et double porte. */}
      <mesh position={[0, 1.4, -4.38]}>
        <boxGeometry args={[2.2, 2.8, 0.1]} />
        <meshBasicMaterial color="#050303" />
      </mesh>
      <mesh castShadow position={[0, 2.9, -4.3]}>
        <boxGeometry args={[2.5, 0.3, 0.3]} />
        <Mat color="#5a4f47" />
      </mesh>
      <group ref={left} position={[-1, 0, -4.25]}>
        <mesh castShadow position={[0.5, 1.35, 0]}>
          <boxGeometry args={[1, 2.7, 0.12]} />
          <Mat color={PALETTE.woodDark} />
        </mesh>
        <mesh position={[0.8, 1.3, 0.08]}>
          <torusGeometry args={[0.1, 0.02, 6, 12]} />
          <Mat color={PALETTE.iron} metalness={0.7} />
        </mesh>
      </group>
      <group ref={right} position={[1, 0, -4.25]}>
        <mesh castShadow position={[-0.5, 1.35, 0]}>
          <boxGeometry args={[1, 2.7, 0.12]} />
          <Mat color={PALETTE.woodDark} />
        </mesh>
        <mesh position={[-0.8, 1.3, 0.08]}>
          <torusGeometry args={[0.1, 0.02, 6, 12]} />
          <Mat color={PALETTE.iron} metalness={0.7} />
        </mesh>
      </group>
      {/* Lueur derrière la porte. */}
      <pointLight position={[0, 1.4, -5.2]} intensity={open ? 4 : 0} color="#7aa7ff" distance={5} />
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
      <mesh castShadow position={[0, 0.3, 0]}>
        <boxGeometry args={[1, 0.6, 0.6]} />
        <Mat color={PALETTE.wood} />
      </mesh>
      <mesh position={[0, 0.62, 0]}>
        <boxGeometry args={[0.9, 0.08, 0.5]} />
        <Mat
          color={PALETTE.gold}
          emissive={PALETTE.gold}
          emissiveIntensity={0.9}
          metalness={0.8}
          roughness={0.3}
        />
      </mesh>
      <group ref={lid} position={[0, 0.6, -0.3]}>
        <mesh castShadow position={[0, 0.12, 0.3]}>
          <boxGeometry args={[1.02, 0.24, 0.62]} />
          <Mat color={PALETTE.woodDark} />
        </mesh>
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
          height={fighter.kind === 'troll' ? 3.1 : 2}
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

/** Modèle de chaque sorte de combattant, assemblé à partir de formes simples. */
function FighterModel({ kind, me }: { kind: string; me?: boolean }) {
  if (kind === 'goblin') return <Goblin />
  if (kind === 'skeleton') return <Skeleton />
  if (kind === 'troll') return <Troll />
  return <Hero companion={kind === 'companion'} me={me} />
}

function Hero({ companion, me }: { companion: boolean; me?: boolean }) {
  const tunic = companion ? '#3f8f86' : me ? '#3e6fd8' : '#8a4fbf'
  return (
    <group>
      {/* Jambes. */}
      {[-0.13, 0.13].map((x) => (
        <mesh key={x} castShadow position={[x, 0.3, 0]}>
          <boxGeometry args={[0.16, 0.6, 0.18]} />
          <Mat color="#3b2f2a" />
        </mesh>
      ))}
      {/* Torse et cape. */}
      <mesh castShadow position={[0, 0.85, 0]}>
        <boxGeometry args={[0.5, 0.6, 0.3]} />
        <Mat color={tunic} />
      </mesh>
      <mesh castShadow position={[0, 0.8, -0.18]} rotation={[0.08, 0, 0]}>
        <boxGeometry args={[0.56, 0.8, 0.04]} />
        <Mat color={companion ? '#25554f' : '#7a1f2b'} />
      </mesh>
      <mesh position={[0, 0.6, 0]}>
        <boxGeometry args={[0.52, 0.08, 0.32]} />
        <Mat color={PALETTE.woodDark} />
      </mesh>
      {/* Tête et casque. */}
      <mesh castShadow position={[0, 1.35, 0]}>
        <icosahedronGeometry args={[0.2, 1]} />
        <Mat color="#e2b48c" />
      </mesh>
      <mesh castShadow position={[0, 1.45, 0]}>
        <sphereGeometry args={[0.23, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <Mat color={PALETTE.stoneLight} metalness={0.6} roughness={0.35} />
      </mesh>
      {companion && (
        <mesh position={[0, 1.38, 0.19]}>
          <boxGeometry args={[0.24, 0.05, 0.02]} />
          <meshBasicMaterial color="#7af0e0" toneMapped={false} />
        </mesh>
      )}
      {/* Épée et bouclier. */}
      <group position={[0.36, 0.85, 0.12]} rotation={[0.3, 0, -0.1]}>
        <mesh castShadow position={[0, 0.35, 0]}>
          <boxGeometry args={[0.06, 0.7, 0.02]} />
          <Mat color="#dfe6ef" metalness={0.8} roughness={0.2} />
        </mesh>
        <mesh position={[0, 0, 0]}>
          <boxGeometry args={[0.22, 0.04, 0.05]} />
          <Mat color={PALETTE.gold} metalness={0.7} />
        </mesh>
      </group>
      <mesh castShadow position={[-0.34, 0.85, 0.12]} rotation={[0, -0.3, 0]}>
        <cylinderGeometry args={[0.24, 0.24, 0.05, 8]} />
        <Mat color={companion ? '#2f6f68' : '#7a1f2b'} metalness={0.3} />
      </mesh>
    </group>
  )
}

function Goblin() {
  return (
    <group scale={0.85}>
      {[-0.1, 0.1].map((x) => (
        <mesh key={x} castShadow position={[x, 0.2, 0]}>
          <boxGeometry args={[0.12, 0.4, 0.14]} />
          <Mat color="#4c6b2a" />
        </mesh>
      ))}
      <mesh castShadow position={[0, 0.6, 0]}>
        <icosahedronGeometry args={[0.3, 0]} />
        <Mat color="#6f8f3a" />
      </mesh>
      <mesh castShadow position={[0, 1.02, 0.02]}>
        <icosahedronGeometry args={[0.24, 0]} />
        <Mat color="#7fa443" />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} castShadow position={[side * 0.3, 1.08, 0]} rotation={[0, 0, side * -1.2]}>
          <coneGeometry args={[0.07, 0.34, 4]} />
          <Mat color="#7fa443" />
        </mesh>
      ))}
      {[-0.08, 0.08].map((x) => (
        <mesh key={x} position={[x, 1.07, 0.21]} userData={{ flashable: false }}>
          <sphereGeometry args={[0.035, 6, 6]} />
          <meshBasicMaterial color="#ffd23f" toneMapped={false} />
        </mesh>
      ))}
      <mesh castShadow position={[0.32, 0.6, 0.15]} rotation={[0.6, 0, 0]}>
        <coneGeometry args={[0.04, 0.4, 4]} />
        <Mat color="#c7ccd6" metalness={0.7} />
      </mesh>
    </group>
  )
}

function Skeleton() {
  return (
    <group>
      {[-0.11, 0.11].map((x) => (
        <mesh key={x} castShadow position={[x, 0.32, 0]}>
          <cylinderGeometry args={[0.04, 0.04, 0.64, 5]} />
          <Mat color="#e8e2d2" />
        </mesh>
      ))}
      <mesh castShadow position={[0, 0.68, 0]}>
        <boxGeometry args={[0.3, 0.1, 0.16]} />
        <Mat color="#e8e2d2" />
      </mesh>
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} castShadow position={[0, 0.82 + i * 0.1, 0]}>
          <torusGeometry args={[0.17 - i * 0.015, 0.025, 4, 10]} />
          <Mat color="#ddd6c4" />
        </mesh>
      ))}
      <mesh castShadow position={[0, 1.35, 0]}>
        <icosahedronGeometry args={[0.2, 1]} />
        <Mat color="#f1ece0" />
      </mesh>
      {[-0.07, 0.07].map((x) => (
        <mesh key={x} position={[x, 1.37, 0.16]} userData={{ flashable: false }}>
          <sphereGeometry args={[0.045, 6, 6]} />
          <meshBasicMaterial color="#7af0ff" toneMapped={false} />
        </mesh>
      ))}
      <group position={[0.3, 0.95, 0.1]} rotation={[0.4, 0, -0.2]}>
        <mesh castShadow position={[0, 0.3, 0]}>
          <boxGeometry args={[0.05, 0.6, 0.02]} />
          <Mat color="#9aa0aa" metalness={0.6} roughness={0.5} />
        </mesh>
      </group>
    </group>
  )
}

function Troll() {
  return (
    <group scale={1.55}>
      {[-0.17, 0.17].map((x) => (
        <mesh key={x} castShadow position={[x, 0.28, 0]}>
          <cylinderGeometry args={[0.13, 0.15, 0.56, 6]} />
          <Mat color="#5d6a4a" />
        </mesh>
      ))}
      <mesh castShadow position={[0, 0.9, 0]} scale={[1, 0.9, 0.8]}>
        <icosahedronGeometry args={[0.5, 0]} />
        <Mat color="#728259" />
      </mesh>
      <mesh castShadow position={[0, 0.75, 0.05]}>
        <boxGeometry args={[0.7, 0.14, 0.5]} />
        <Mat color="#5a3a22" />
      </mesh>
      <mesh castShadow position={[0, 1.42, 0.12]}>
        <icosahedronGeometry args={[0.26, 0]} />
        <Mat color="#8a9a6b" />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} castShadow position={[side * 0.12, 1.36, 0.36]} rotation={[-0.4, 0, 0]}>
          <coneGeometry args={[0.04, 0.14, 4]} />
          <Mat color="#f1ece0" />
        </mesh>
      ))}
      {[-0.09, 0.09].map((x) => (
        <mesh key={x} position={[x, 1.5, 0.34]} userData={{ flashable: false }}>
          <sphereGeometry args={[0.035, 6, 6]} />
          <meshBasicMaterial color="#ff4d3d" toneMapped={false} />
        </mesh>
      ))}
      {/* Bras et massue. */}
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          castShadow
          position={[side * 0.55, 0.85, 0.05]}
          rotation={[0, 0, side * 0.25]}
        >
          <cylinderGeometry args={[0.1, 0.12, 0.7, 6]} />
          <Mat color="#728259" />
        </mesh>
      ))}
      <group position={[0.62, 0.5, 0.25]} rotation={[0.9, 0, -0.2]}>
        <mesh castShadow position={[0, 0.3, 0]}>
          <cylinderGeometry args={[0.05, 0.12, 0.8, 6]} />
          <Mat color={PALETTE.woodDark} />
        </mesh>
        <mesh castShadow position={[0, 0.72, 0]}>
          <dodecahedronGeometry args={[0.16, 0]} />
          <Mat color={PALETTE.wood} />
        </mesh>
      </group>
    </group>
  )
}
