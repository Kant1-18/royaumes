'use client'
import { OrbitControls, Sparkles } from '@react-three/drei'
import { type ThreeEvent, useFrame } from '@react-three/fiber'
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  Color,
  type Group,
  type InstancedMesh,
  MathUtils,
  Matrix4,
  type Mesh,
  Quaternion,
  Vector3,
} from 'three'
import { Burst, Flame, Ink, Mat, PALETTE, RBox, SceneLabel, Smoke, seeded } from './kit'
import { Stage } from './stage'

/**
 * Village en 3D : une île flottante sur laquelle chaque bâtiment grandit avec son niveau.
 * La scène ne connaît que des niveaux et des noms : aucune règle du jeu n'est calculée ici.
 */
export interface VillageSceneProps {
  /** Nom du village, affiché sur la bannière du donjon central ; vide avant la fondation. */
  name?: string
  /** Niveau de chaque bâtiment, par identifiant (sawmill, quarry, farm, barracks...). */
  levels: Record<string, number>
  /** Libellé affiché au-dessus de chaque bâtiment. */
  labels?: Record<string, string>
  selected?: string | null
  onSelect?: (building: string) => void
  /** Rotation automatique de la caméra. */
  autoRotate?: boolean
  overlay?: ReactNode
  top?: ReactNode
  className?: string
  /** Couleurs choisies par le joueur ; celles de la palette par défaut. */
  look?: Partial<SceneLook>
}

/** Couleurs personnalisables du village : toits, bannière, herbe et feuillage. */
export interface SceneLook {
  roof: string
  /** Toits secondaires : tours du donjon, forge et caserne. */
  roof2: string
  banner: string
  grass: string
  leaf: string
  leafLight: string
}

const DEFAULT_LOOK: SceneLook = {
  roof: PALETTE.roof,
  roof2: PALETTE.roofBlue,
  banner: PALETTE.gold,
  grass: PALETTE.grass,
  leaf: PALETTE.leaf,
  leafLight: PALETTE.leafLight,
}

/** Apparence du village, transmise aux bâtiments sans passer par chaque composant. */
const LookContext = createContext<SceneLook>(DEFAULT_LOOK)
const useLook = () => useContext(LookContext)

/** Emplacement de chaque bâtiment sur l'île. */
const SLOTS: Record<string, { position: [number, number, number]; rotation: number }> = {
  sawmill: { position: [-3.3, 0, 1.5], rotation: 0.6 },
  quarry: { position: [3.2, 0, 1.7], rotation: -0.5 },
  mine: { position: [2.6, 0, -2.6], rotation: -2.4 },
  forge: { position: [-2.7, 0, -2.3], rotation: 2.3 },
  farm: { position: [2.1, 0, 3.8], rotation: -0.4 },
  wall: { position: [-2.1, 0, 3.8], rotation: 0.4 },
  smelter: { position: [4.2, 0, -0.6], rotation: -1.6 },
  barracks: { position: [0, 0, -4], rotation: Math.PI },
}

/** Couleur de la bannière selon le palier du bâtiment. */
function tierColor(level: number) {
  if (level >= 75) return '#4fe3ff'
  if (level >= 50) return '#b06cff'
  if (level >= 25) return PALETTE.gold
  if (level >= 10) return '#d7dde8'
  return '#c27a44'
}

/**
 * Taille d'un bâtiment selon son niveau : elle croît vite au début puis plafonne, pour qu'un
 * bâtiment de niveau 100 tienne encore sur l'île.
 */
const scaleOf = (level: number) =>
  level === 0 ? 0.85 : 0.78 + Math.min(0.42, Math.log2(level + 1) * 0.085)

export function VillageScene(props: VillageSceneProps) {
  const { roof, roof2, banner, grass, leaf, leafLight } = { ...DEFAULT_LOOK, ...props.look }
  const look = useMemo(
    () => ({ roof, roof2, banner, grass, leaf, leafLight }),
    [roof, roof2, banner, grass, leaf, leafLight],
  )
  return (
    <Stage
      label="Vue en trois dimensions du village"
      camera={{ position: [10, 8.5, 11.5], fov: 38 }}
      overlay={props.overlay}
      top={props.top}
      className={props.className}
    >
      <LookContext.Provider value={look}>
        <VillageWorld {...props} />
      </LookContext.Provider>
    </Stage>
  )
}

function VillageWorld({
  name,
  levels,
  labels,
  selected,
  onSelect,
  autoRotate = true,
}: VillageSceneProps) {
  const [hovered, setHovered] = useState<string | null>(null)

  // Le curseur signale les bâtiments cliquables.
  useEffect(() => {
    document.body.style.cursor = hovered && onSelect ? 'pointer' : ''
    return () => {
      document.body.style.cursor = ''
    }
  }, [hovered, onSelect])

  return (
    <>
      <fog attach="fog" args={['#cdeeff', 28, 62]} />
      <hemisphereLight args={['#d6f0ff', '#7fb36a', 1.25]} />
      <directionalLight
        position={[8, 14, 6]}
        intensity={2.6}
        color="#fff4dc"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-8}
        shadow-camera-right={8}
        shadow-camera-top={8}
        shadow-camera-bottom={-8}
        shadow-bias={-0.0008}
        shadow-normalBias={0.03}
      />

      <FloatingIsland>
        <Keep name={name} />
        <Trees />
        <Paths />
        {Object.entries(SLOTS).map(([id, slot]) => (
          <BuildingSlot
            key={id}
            id={id}
            level={levels[id] ?? 0}
            label={labels?.[id]}
            position={slot.position}
            rotation={slot.rotation}
            selected={selected === id}
            hovered={hovered === id}
            onHover={setHovered}
            onSelect={onSelect}
          />
        ))}
      </FloatingIsland>

      <Clouds />
      <Sparkles
        count={60}
        scale={[18, 6, 18]}
        position={[0, 3, 0]}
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
        minDistance={10}
        maxDistance={24}
        minPolarAngle={0.45}
        maxPolarAngle={1.25}
        autoRotate={autoRotate && !hovered}
        autoRotateSpeed={0.35}
        target={[0, 0.6, 0]}
      />
    </>
  )
}

// ---------------------------------------------------------------------------
// Décor
// ---------------------------------------------------------------------------

/** Île flottante : plateau d'herbe aux bords arrondis et dôme de roche, qui ondule doucement. */
function FloatingIsland({ children }: { children: ReactNode }) {
  const look = useLook()
  const group = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (group.current) group.current.position.y = Math.sin(clock.elapsedTime * 0.6) * 0.12
  })
  const pebbles = useMemo(() => {
    const random = seeded(7)
    return Array.from({ length: 10 }, (_, i) => {
      const angle = (i / 10) * Math.PI * 2 + random() * 0.4
      const radius = 3.2 + random() * 1.8
      return {
        key: i,
        position: [Math.cos(angle) * radius, -1.4 - random() * 1.6, Math.sin(angle) * radius] as [
          number,
          number,
          number,
        ],
        scale: 0.5 + random() * 0.6,
      }
    })
  }, [])
  return (
    <group ref={group}>
      {/* Plateau d'herbe, dont le bord est arrondi par un tore. */}
      <mesh receiveShadow position={[0, -0.15, 0]}>
        <cylinderGeometry args={[6, 6, 0.3, 64]} />
        <Mat color={look.grass} />
      </mesh>
      <mesh position={[0, -0.15, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[6, 0.15, 12, 64]} />
        <Mat color={look.grass} />
        <Ink thickness={0.06} />
      </mesh>
      {/* Couche de terre. */}
      <mesh position={[0, -0.6, 0]}>
        <cylinderGeometry args={[6.02, 5.7, 0.6, 64]} />
        <Mat color={PALETTE.dirt} />
      </mesh>
      {/* Dôme de roche sous l'île. */}
      <mesh position={[0, -0.9, 0]} scale={[5.7, 3.4, 5.7]}>
        <sphereGeometry args={[1, 48, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
        <Mat color={PALETTE.rockDark} />
      </mesh>
      {pebbles.map((rock) => (
        <mesh key={rock.key} position={rock.position} scale={rock.scale}>
          <icosahedronGeometry args={[0.7, 2]} />
          <Mat color={PALETTE.rock} />
        </mesh>
      ))}
      {children}
    </group>
  )
}

/** Donjon central du village, avec la bannière portant son nom. */
function Keep({ name }: { name?: string }) {
  const look = useLook()
  const flag = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (flag.current) flag.current.rotation.y = Math.sin(clock.elapsedTime * 2.2) * 0.25
  })
  const towers: [number, number][] = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]
  return (
    <group position={[0, 0, 0]}>
      <RBox args={[2, 1, 2]} castShadow receiveShadow position={[0, 0.5, 0]}>
        <Mat color={PALETTE.stone} />
        <Ink />
      </RBox>
      {towers.map(([x, z]) => (
        <group key={`${x}${z}`} position={[x, 0, z]}>
          <mesh castShadow position={[0, 0.8, 0]}>
            <cylinderGeometry args={[0.34, 0.38, 1.6, 24]} />
            <Mat color={PALETTE.stoneLight} />
            <Ink />
          </mesh>
          <mesh castShadow position={[0, 1.9, 0]}>
            <coneGeometry args={[0.5, 0.75, 24]} />
            <Mat color={look.roof2} />
            <Ink />
          </mesh>
          <mesh position={[0, 2.32, 0]}>
            <sphereGeometry args={[0.07, 12, 8]} />
            <Mat color={PALETTE.gold} emissive={PALETTE.gold} emissiveIntensity={0.3} />
          </mesh>
        </group>
      ))}
      <RBox args={[1.1, 1.3, 1.1]} castShadow position={[0, 1.6, 0]}>
        <Mat color={PALETTE.stoneLight} />
        <Ink />
      </RBox>
      <mesh castShadow position={[0, 2.7, 0]}>
        <coneGeometry args={[0.85, 1, 24]} />
        <Mat color={look.roof} />
        <Ink />
      </mesh>
      {/* Porte arrondie. */}
      <mesh position={[0, 0.3, 1.02]}>
        <cylinderGeometry args={[0.26, 0.26, 0.05, 24, 1, false, -Math.PI / 2, Math.PI]} />
        <Mat color={PALETTE.woodDark} />
      </mesh>
      <RBox args={[0.52, 0.32, 0.05]} position={[0, 0.16, 1.02]}>
        <Mat color={PALETTE.woodDark} />
      </RBox>
      {/* Mât et bannière. */}
      <mesh position={[0, 3.55, 0]}>
        <cylinderGeometry args={[0.03, 0.03, 1, 12]} />
        <Mat color={PALETTE.woodDark} />
      </mesh>
      <group ref={flag} position={[0, 3.85, 0]}>
        <RBox args={[0.6, 0.36, 0.04]} position={[0.32, 0, 0]}>
          <Mat color={look.banner} emissive={look.banner} emissiveIntensity={0.25} />
        </RBox>
      </group>
      {name && <SceneLabel text={name} selected position={[0, 4.5, 0]} />}
    </group>
  )
}

/**
 * Arbres « boules » disposés autour de l'île, à l'écart des bâtiments. Les troncs et les
 * feuillages sont instanciés : quelques appels de rendu suffisent pour toute la forêt.
 */
function Trees() {
  const look = useLook()
  const trunks = useRef<InstancedMesh>(null)
  const crowns = useRef<InstancedMesh>(null)
  const trees = useMemo(() => {
    const random = seeded(42)
    const result: { x: number; z: number; scale: number; light: boolean }[] = []
    let attempts = 0
    while (result.length < 24 && attempts < 400) {
      attempts++
      const angle = random() * Math.PI * 2
      const radius = 2.2 + random() * 3.4
      const x = Math.cos(angle) * radius
      const z = Math.sin(angle) * radius
      const nearBuilding = Object.values(SLOTS).some(
        ({ position }) => Math.hypot(position[0] - x, position[2] - z) < 1.6,
      )
      const onPath = Math.abs(x) < 0.7 && z > 1
      if (nearBuilding || onPath || Math.hypot(x, z) < 2) continue
      result.push({ x, z, scale: 0.6 + random() * 0.55, light: random() > 0.5 })
    }
    return result
  }, [])

  useLayoutEffect(() => {
    const matrix = new Matrix4()
    const position = new Vector3()
    const rotation = new Quaternion()
    const size = new Vector3()
    const light = new Color(look.leafLight)
    const dark = new Color(look.leaf)
    trees.forEach((tree, i) => {
      position.set(tree.x, 0.3 * tree.scale, tree.z)
      size.setScalar(tree.scale)
      trunks.current?.setMatrixAt(i, matrix.compose(position, rotation, size))
      // Deux boules par arbre : une grosse en bas, une plus petite au sommet.
      position.set(tree.x, 0.95 * tree.scale, tree.z)
      size.set(tree.scale, tree.scale * 0.92, tree.scale)
      crowns.current?.setMatrixAt(i * 2, matrix.compose(position, rotation, size))
      position.set(tree.x + 0.08 * tree.scale, 1.42 * tree.scale, tree.z - 0.05 * tree.scale)
      size.setScalar(tree.scale * 0.68)
      crowns.current?.setMatrixAt(i * 2 + 1, matrix.compose(position, rotation, size))
      crowns.current?.setColorAt(i * 2, tree.light ? light : dark)
      crowns.current?.setColorAt(i * 2 + 1, tree.light ? light : dark)
    })
    for (const mesh of [trunks.current, crowns.current]) {
      if (!mesh) continue
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      mesh.computeBoundingSphere()
    }
  }, [trees, look])

  return (
    <>
      <instancedMesh ref={trunks} args={[undefined, undefined, trees.length]} castShadow>
        <cylinderGeometry args={[0.09, 0.13, 0.6, 12]} />
        <Mat color={PALETTE.woodDark} />
      </instancedMesh>
      <instancedMesh ref={crowns} args={[undefined, undefined, trees.length * 2]} castShadow>
        <icosahedronGeometry args={[0.5, 2]} />
        <Mat color="#ffffff" />
      </instancedMesh>
    </>
  )
}

/** Chemins de sable qui relient le donjon aux bâtiments. */
function Paths() {
  return (
    <>
      {Object.values(SLOTS).map(({ position }) => {
        const length = Math.hypot(position[0], position[2])
        const angle = Math.atan2(position[0], position[2])
        return (
          <mesh
            key={position.join()}
            receiveShadow
            position={[position[0] / 2, 0.011, position[2] / 2]}
            rotation={[-Math.PI / 2, 0, angle]}
          >
            <planeGeometry args={[0.55, length]} />
            <Mat color={PALETTE.path} />
          </mesh>
        )
      })}
      <mesh receiveShadow position={[0, 0.012, 2.4]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.65, 3]} />
        <Mat color={PALETTE.path} />
      </mesh>
    </>
  )
}

/** Nuages ronds qui dérivent lentement sous l'île : une seule géométrie instanciée. */
function Clouds() {
  const group = useRef<Group>(null)
  const puffs = useRef<InstancedMesh>(null)
  useFrame((_, delta) => {
    if (group.current) group.current.rotation.y += delta * 0.02
  })
  const transforms = useMemo(() => {
    const random = seeded(3)
    const result: { position: Vector3; scale: Vector3 }[] = []
    // Une mer de nuages, sous le plateau : elle ne masque jamais le village.
    for (let i = 0; i < 9; i++) {
      const angle = (i / 9) * Math.PI * 2
      const radius = 8 + random() * 4
      const center = new Vector3(
        Math.cos(angle) * radius,
        -4.6 + random() * 1.8,
        Math.sin(angle) * radius,
      )
      const scale = 1 + random() * 0.7
      for (let j = 0; j < 4; j++) {
        const r = (0.6 + random() * 0.4) * scale
        result.push({
          position: center
            .clone()
            .add(new Vector3((j * 0.7 - 1) * scale, random() * 0.2, random() * 0.4)),
          scale: new Vector3(r, r * 0.7, r),
        })
      }
    }
    return result
  }, [])
  useLayoutEffect(() => {
    const matrix = new Matrix4()
    const rotation = new Quaternion()
    transforms.forEach(({ position, scale }, i) => {
      puffs.current?.setMatrixAt(i, matrix.compose(position, rotation, scale))
    })
    if (puffs.current) {
      puffs.current.instanceMatrix.needsUpdate = true
      puffs.current.computeBoundingSphere()
    }
  }, [transforms])
  return (
    <group ref={group}>
      <instancedMesh ref={puffs} args={[undefined, undefined, transforms.length]}>
        <icosahedronGeometry args={[1, 3]} />
        <Mat color={PALETTE.cloud} />
      </instancedMesh>
    </group>
  )
}

// ---------------------------------------------------------------------------
// Bâtiments
// ---------------------------------------------------------------------------

/**
 * Emplacement d'un bâtiment : il gère le survol, la sélection, la taille selon le niveau
 * et l'animation d'amélioration. Un bâtiment non construit apparaît comme un chantier.
 */
function BuildingSlot({
  id,
  level,
  label,
  position,
  rotation,
  selected,
  hovered,
  onHover,
  onSelect,
}: {
  id: string
  level: number
  label?: string
  position: [number, number, number]
  rotation: number
  selected: boolean
  hovered: boolean
  onHover: (id: string | null) => void
  onSelect?: (id: string) => void
}) {
  const group = useRef<Group>(null)
  const ring = useRef<Mesh>(null)
  // Chaque montée de niveau déclenche un rebond et un anneau doré.
  const [upgrades, setUpgrades] = useState(0)
  const previous = useRef(level)
  const bounce = useRef(0)
  useEffect(() => {
    if (level > previous.current) {
      setUpgrades((n) => n + 1)
      bounce.current = 1
    }
    previous.current = level
  }, [level])

  useFrame(({ clock }, delta) => {
    const g = group.current
    if (!g) return
    const target = scaleOf(level)
    bounce.current = Math.max(0, bounce.current - delta * 1.6)
    const pop = Math.sin(bounce.current * Math.PI) * 0.25
    const s = MathUtils.damp(g.scale.x, target + pop, 6, delta)
    g.scale.setScalar(s)
    g.position.y = MathUtils.damp(g.position.y, hovered || selected ? 0.18 : 0, 8, delta)
    if (ring.current) {
      ring.current.rotation.z = clock.elapsedTime * 0.6
      ring.current.visible = hovered || selected
    }
  })

  const interactive = !!onSelect
  return (
    <group position={position}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: groupe three.js, pas un élément HTML ; la même action existe en 2D. */}
      <group
        ref={group}
        rotation={[0, rotation, 0]}
        onPointerOver={(e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation()
          onHover(id)
        }}
        onPointerOut={() => onHover(null)}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation()
          onSelect?.(id)
        }}
      >
        {level === 0 ? <ConstructionSite /> : <Model id={id} level={level} />}
        {level > 0 && <Banner level={level} />}
      </group>
      {/* Socle lumineux au survol et à la sélection. */}
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]} visible={false}>
        <ringGeometry args={[1.25, 1.4, 40, 1, 0, Math.PI * 1.6]} />
        <meshBasicMaterial
          color={selected ? PALETTE.gold : '#ffffff'}
          transparent
          opacity={0.85}
          toneMapped={false}
        />
      </mesh>
      <Burst trigger={upgrades} />
      {upgrades > 0 && (
        <Sparkles
          key={upgrades}
          count={30}
          scale={[2.4, 2.6, 2.4]}
          position={[0, 1.2, 0]}
          size={5}
          speed={1.2}
          color={PALETTE.gold}
        />
      )}
      {/* L'étiquette reste montée : seule sa visibilité change, ce qui évite de recréer
          sa racine React à chaque survol. */}
      {label && (
        <SceneLabel
          text={`${label} · ${level === 0 ? 'à construire' : `niv. ${level}`}`}
          selected={selected}
          visible={!interactive || hovered || selected}
          position={[0, 2.9, 0]}
        />
      )}
    </group>
  )
}

/** Petite bannière dont la couleur indique le palier du bâtiment. */
function Banner({ level }: { level: number }) {
  const cloth = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (cloth.current) cloth.current.rotation.y = Math.sin(clock.elapsedTime * 3 + level) * 0.3
  })
  const color = tierColor(level)
  return (
    <group position={[0.9, 0, 0.7]}>
      <mesh position={[0, 0.9, 0]}>
        <cylinderGeometry args={[0.025, 0.025, 1.8, 24]} />
        <Mat color={PALETTE.woodDark} />
      </mesh>
      <group ref={cloth} position={[0, 1.6, 0]}>
        <RBox args={[0.36, 0.26, 0.015]} position={[0.18, 0, 0]}>
          <Mat color={color} emissive={color} emissiveIntensity={level >= 50 ? 0.8 : 0.2} />
        </RBox>
      </group>
    </group>
  )
}

/** Chantier : piquets, cordes et contour fantôme du futur bâtiment. */
function ConstructionSite() {
  const ghost = useRef<Mesh>(null)
  useFrame(({ clock }) => {
    if (ghost.current) {
      const material = ghost.current.material as { opacity: number }
      material.opacity = 0.12 + (Math.sin(clock.elapsedTime * 2) + 1) * 0.06
    }
  })
  const stakes: [number, number][] = [
    [-0.7, -0.6],
    [0.7, -0.6],
    [-0.7, 0.6],
    [0.7, 0.6],
  ]
  return (
    <group>
      <mesh receiveShadow position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1.8, 1.6]} />
        <Mat color={PALETTE.dirt} />
      </mesh>
      {stakes.map(([x, z]) => (
        <RBox args={[0.07, 0.6, 0.07]} key={`${x}${z}`} castShadow position={[x, 0.3, z]}>
          <Mat color={PALETTE.wood} />
        </RBox>
      ))}
      <mesh ref={ghost} position={[0, 0.6, 0]}>
        <boxGeometry args={[1.3, 1.1, 1.1]} />
        <meshBasicMaterial color={PALETTE.gold} transparent opacity={0.15} wireframe />
      </mesh>
      <mesh castShadow position={[0.3, 0.08, 0.2]} rotation={[0, 0.4, Math.PI / 2]}>
        <cylinderGeometry args={[0.08, 0.08, 0.8, 24]} />
        <Mat color={PALETTE.wood} />
      </mesh>
    </group>
  )
}

/** Modèle du bâtiment, enrichi de détails à mesure que son niveau augmente. */
function Model({ id, level }: { id: string; level: number }) {
  if (id === 'sawmill') return <Sawmill level={level} />
  if (id === 'quarry') return <Quarry level={level} />
  if (id === 'mine') return <Mine level={level} />
  if (id === 'forge') return <Forge level={level} />
  if (id === 'farm') return <Farm level={level} />
  if (id === 'smelter') return <Smelter level={level} />
  if (id === 'barracks') return <Barracks level={level} />
  if (id === 'wall') return <Wall level={level} />
  return null
}

/** Toit à deux pans : un prisme triangulaire dont la base repose à la hauteur y. */
function GableRoof({
  width,
  depth,
  height,
  color,
  y,
}: {
  width: number
  depth: number
  height: number
  color: string
  y: number
}) {
  // Le cylindre à trois faces, couché, forme un prisme : sa section va de -r/2 à r.
  const sz = height / 1.5
  return (
    <mesh
      castShadow
      position={[0, y + sz / 2, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      scale={[width / Math.sqrt(3), 1, sz]}
    >
      <cylinderGeometry args={[1, 1, depth, 3]} />
      <Mat color={color} />
      <Ink />
    </mesh>
  )
}

/** Scierie : cabane en bois, lame qui tourne et piles de rondins. */
function Sawmill({ level }: { level: number }) {
  const look = useLook()
  const blade = useRef<Mesh>(null)
  useFrame((_, delta) => {
    if (blade.current) blade.current.rotation.z -= delta * (2 + level * 0.5)
  })
  const logs = Math.min(9, 1 + Math.floor(level / 1.2))
  return (
    <group>
      <RBox args={[1.4, 0.9, 1]} castShadow receiveShadow position={[0, 0.45, 0]}>
        <Mat color={PALETTE.wood} />
        <Ink />
      </RBox>
      <GableRoof width={1.6} depth={1.2} height={0.55} color={look.roof} y={0.9} />
      {level >= 5 && (
        <RBox args={[0.5, 0.4, 0.5]} castShadow position={[-0.4, 1.4, 0]}>
          <Mat color={PALETTE.woodDark} />
        </RBox>
      )}
      <mesh ref={blade} position={[0.72, 0.55, 0.2]} rotation={[0, Math.PI / 2, 0]}>
        <cylinderGeometry args={[0.38, 0.38, 0.03, 24]} />
        <Mat color={PALETTE.iron} metalness={0.6} roughness={0.3} />
      </mesh>
      {Array.from({ length: logs }, (_, i) => {
        const row = Math.floor(i / 3)
        const col = i % 3
        return (
          <mesh
            // biome-ignore lint/suspicious/noArrayIndexKey: éléments décoratifs fixes et ordonnés.
            key={i}
            castShadow
            position={[-0.3 + col * 0.24 + row * 0.12, 0.1 + row * 0.2, -0.85]}
            rotation={[0, 0, Math.PI / 2]}
          >
            <cylinderGeometry args={[0.1, 0.1, 0.9, 24]} />
            <Mat color={i % 2 ? PALETTE.wood : '#b57d47'} />
          </mesh>
        )
      })}
    </group>
  )
}

/** Carrière : fosse en gradins, blocs taillés et grue qui pivote. */
function Quarry({ level }: { level: number }) {
  const crane = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (crane.current) crane.current.rotation.y = Math.sin(clock.elapsedTime * 0.5) * 0.9
  })
  const blocks = Math.min(8, 1 + Math.floor(level * 0.8))
  return (
    <group>
      {[0, 1, 2].map((step) => (
        <RBox
          args={[1.7 - step * 0.4, 0.24, 1.3 - step * 0.3]}
          key={step}
          castShadow
          receiveShadow
          position={[0, 0.12 + step * 0.22, -0.2 * step]}
        >
          <Mat color={step % 2 ? PALETTE.rock : PALETTE.stone} />
          <Ink />
        </RBox>
      ))}
      {Array.from({ length: blocks }, (_, i) => (
        <RBox
          args={[0.3, 0.22, 0.3]}
          // biome-ignore lint/suspicious/noArrayIndexKey: éléments décoratifs fixes et ordonnés.
          key={i}
          castShadow
          position={[-0.6 + (i % 4) * 0.36, 0.13 + Math.floor(i / 4) * 0.24, 0.85]}
        >
          <Mat color={PALETTE.stoneLight} />
        </RBox>
      ))}
      <group position={[0.75, 0, -0.5]}>
        <RBox args={[0.1, 1.6, 0.1]} castShadow position={[0, 0.8, 0]}>
          <Mat color={PALETTE.woodDark} />
        </RBox>
        <group ref={crane} position={[0, 1.55, 0]}>
          <RBox args={[1, 0.08, 0.08]} castShadow position={[-0.45, 0, 0]}>
            <Mat color={PALETTE.wood} />
          </RBox>
          <RBox args={[0.02, 0.6, 0.02]} position={[-0.9, -0.3, 0]}>
            <Mat color="#333" />
          </RBox>
          <RBox args={[0.2, 0.16, 0.2]} castShadow position={[-0.9, -0.65, 0]}>
            <Mat color={PALETTE.stoneLight} />
          </RBox>
        </group>
      </group>
    </group>
  )
}

/** Mine : colline percée d'une galerie, wagonnet qui va et vient, pépites qui scintillent. */
function Mine({ level }: { level: number }) {
  const cart = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (cart.current) cart.current.position.z = 0.75 + Math.sin(clock.elapsedTime * 0.9) * 0.35
  })
  const nuggets = Math.min(10, level + 1)
  return (
    <group>
      <mesh castShadow receiveShadow position={[0, 0.45, -0.3]} scale={[1.3, 0.9, 1]}>
        <icosahedronGeometry args={[1, 2]} />
        <Mat color={PALETTE.rock} />
        <Ink />
      </mesh>
      <RBox args={[0.6, 0.7, 0.3]} position={[0, 0.35, 0.55]}>
        <meshBasicMaterial color="#0b0b0f" />
      </RBox>
      {/* Étais en bois de l'entrée. */}
      {[-0.34, 0.34].map((x) => (
        <RBox args={[0.08, 0.76, 0.08]} key={x} castShadow position={[x, 0.38, 0.72]}>
          <Mat color={PALETTE.wood} />
        </RBox>
      ))}
      <RBox args={[0.8, 0.1, 0.1]} castShadow position={[0, 0.78, 0.72]}>
        <Mat color={PALETTE.wood} />
      </RBox>
      {/* Rails et wagonnet. */}
      {[-0.15, 0.15].map((x) => (
        <RBox args={[0.03, 0.03, 1]} key={x} position={[x, 0.02, 1]}>
          <Mat color={PALETTE.iron} metalness={0.5} />
        </RBox>
      ))}
      <group ref={cart} position={[0, 0, 0.75]}>
        <RBox args={[0.4, 0.2, 0.3]} castShadow position={[0, 0.16, 0]}>
          <Mat color={PALETTE.iron} metalness={0.4} />
        </RBox>
        <mesh position={[0, 0.28, 0]}>
          <icosahedronGeometry args={[0.13, 3]} />
          <Mat
            color={PALETTE.gold}
            emissive={PALETTE.gold}
            emissiveIntensity={0.6}
            metalness={0.8}
            roughness={0.25}
          />
        </mesh>
      </group>
      {Array.from({ length: nuggets }, (_, i) => {
        const angle = i * 2.1
        return (
          <mesh
            // biome-ignore lint/suspicious/noArrayIndexKey: éléments décoratifs fixes et ordonnés.
            key={i}
            position={[Math.cos(angle) * 0.9, 0.5 + (i % 3) * 0.22, -0.3 + Math.sin(angle) * 0.6]}
          >
            <octahedronGeometry args={[0.07, 0]} />
            <Mat
              color={PALETTE.gold}
              emissive={PALETTE.gold}
              emissiveIntensity={1.2}
              metalness={0.9}
              roughness={0.2}
            />
          </mesh>
        )
      })}
      {level >= 3 && (
        <Sparkles
          count={6 + level * 2}
          scale={[1.6, 1, 1.4]}
          position={[0, 0.8, -0.2]}
          size={3}
          speed={0.4}
          color={PALETTE.gold}
        />
      )}
    </group>
  )
}

/** Forge : atelier de pierre, cheminée qui fume, foyer incandescent et enclume. */
function Forge({ level }: { level: number }) {
  const look = useLook()
  return (
    <group>
      <RBox args={[1.4, 1, 1.1]} castShadow receiveShadow position={[0, 0.5, 0]}>
        <Mat color={PALETTE.rock} />
        <Ink />
      </RBox>
      <GableRoof width={1.6} depth={1.3} height={0.5} color={look.roof2} y={1} />
      <RBox args={[0.3, 1, 0.3]} castShadow position={[0.45, 1.5, -0.25]}>
        <Mat color={PALETTE.rockDark} />
        <Ink />
      </RBox>
      <group position={[0.45, 2, -0.25]}>
        <Smoke count={5 + Math.min(level, 6)} color="#8f8a85" />
      </group>
      {/* Foyer ouvert, dont la lueur grandit avec le niveau. */}
      <RBox args={[0.55, 0.45, 0.05]} position={[0, 0.35, 0.56]}>
        <meshBasicMaterial color={PALETTE.ember} toneMapped={false} />
      </RBox>
      <group position={[0, 0.25, 0.75]}>
        <Flame scale={0.6} intensity={2 + level * 0.6} distance={3.5} seed={level} />
      </group>
      {/* Enclume. */}
      <group position={[-0.55, 0, 0.85]}>
        <RBox args={[0.18, 0.3, 0.18]} castShadow position={[0, 0.15, 0]}>
          <Mat color={PALETTE.woodDark} />
        </RBox>
        <RBox args={[0.38, 0.12, 0.18]} castShadow position={[0, 0.35, 0]}>
          <Mat color={PALETTE.iron} metalness={0.7} roughness={0.35} />
        </RBox>
      </group>
    </group>
  )
}

/** Ferme : grange rouge, champ de blé qui ondule et meules de foin. */
function Farm({ level }: { level: number }) {
  const field = useRef<Group>(null)
  useFrame(({ clock }) => {
    field.current?.children.forEach((stalk, i) => {
      stalk.rotation.z = Math.sin(clock.elapsedTime * 2 + i * 0.7) * 0.12
    })
  })
  const rows = Math.min(4, 1 + Math.floor(level / 8))
  const stalks = useMemo(() => {
    const result: [number, number][] = []
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < 5; c++) result.push([-0.6 + c * 0.3, 0.35 + r * 0.22])
    return result
  }, [rows])
  const bales = Math.min(4, 1 + Math.floor(level / 10))
  return (
    <group>
      <RBox args={[1, 0.8, 0.8]} castShadow receiveShadow position={[0, 0.4, -0.35]}>
        <Mat color="#d2523f" />
        <Ink />
      </RBox>
      <GableRoof width={1.15} depth={0.95} height={0.5} color={PALETTE.stone} y={0.8} />
      <RBox args={[0.36, 0.5, 0.04]} position={[0, 0.27, 0.06]}>
        <Mat color={PALETTE.stoneLight} />
      </RBox>
      {/* Champ : un carré de terre et des épis qui se balancent au vent. */}
      <mesh
        receiveShadow
        position={[0, 0.02, 0.55 + (rows - 1) * 0.11]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[1.6, 0.3 + rows * 0.22]} />
        <Mat color={PALETTE.dirt} />
      </mesh>
      <group ref={field}>
        {stalks.map(([x, z]) => (
          <mesh key={`${x}:${z}`} castShadow position={[x, 0.2, z]}>
            <coneGeometry args={[0.07, 0.4, 8]} />
            <Mat color={PALETTE.gold} />
          </mesh>
        ))}
      </group>
      {Array.from({ length: bales }, (_, i) => (
        <mesh
          key={`bale-${i.toString()}`}
          castShadow
          position={[0.75, 0.13, -0.6 + i * 0.3]}
          rotation={[0, 0, Math.PI / 2]}
        >
          <cylinderGeometry args={[0.13, 0.13, 0.22, 16]} />
          <Mat color="#e8c35a" />
        </mesh>
      ))}
    </group>
  )
}

/** Fonderie : haut fourneau de pierre, coulée incandescente et lingots de fer. */
function Smelter({ level }: { level: number }) {
  const ingots = Math.min(6, 1 + Math.floor(level / 6))
  return (
    <group>
      <mesh castShadow receiveShadow position={[0, 0.65, 0]}>
        <cylinderGeometry args={[0.45, 0.65, 1.3, 20]} />
        <Mat color={PALETTE.rockDark} />
        <Ink />
      </mesh>
      <mesh castShadow position={[0, 1.4, 0]}>
        <cylinderGeometry args={[0.22, 0.38, 0.3, 16]} />
        <Mat color={PALETTE.rock} />
        <Ink />
      </mesh>
      <group position={[0, 1.6, 0]}>
        <Smoke count={4 + Math.min(level, 8)} color="#6f6a66" />
      </group>
      {/* Bouche du fourneau et rigole de métal en fusion. */}
      <RBox args={[0.4, 0.35, 0.05]} position={[0, 0.3, 0.6]}>
        <meshBasicMaterial color={PALETTE.ember} toneMapped={false} />
      </RBox>
      <RBox args={[0.14, 0.04, 0.7]} position={[0, 0.03, 0.95]}>
        <meshBasicMaterial color="#ffb347" toneMapped={false} />
      </RBox>
      <group position={[0, 0.2, 0.7]}>
        <Flame
          scale={0.45}
          intensity={1.5 + Math.min(level, 20) * 0.15}
          distance={3}
          seed={level + 7}
        />
      </group>
      {Array.from({ length: ingots }, (_, i) => (
        <RBox
          key={`ingot-${i.toString()}`}
          args={[0.24, 0.09, 0.12]}
          castShadow
          position={[-0.75 + (i % 2) * 0.27, 0.05 + Math.floor(i / 2) * 0.1, 0.4]}
        >
          <Mat color={PALETTE.iron} metalness={0.7} roughness={0.35} />
        </RBox>
      ))}
    </group>
  )
}

/** Caserne : tente de commandement, râtelier d'armes et étendard qui claque au vent. */
function Barracks({ level }: { level: number }) {
  const look = useLook()
  const flag = useRef<Mesh>(null)
  useFrame(({ clock }) => {
    if (flag.current) flag.current.rotation.y = Math.sin(clock.elapsedTime * 4) * 0.35
  })
  const tents = Math.min(3, 1 + Math.floor(level / 15))
  const spears = Math.min(6, 2 + Math.floor(level / 5))
  return (
    <group>
      <RBox args={[1.3, 0.7, 0.9]} castShadow receiveShadow position={[0, 0.35, -0.2]}>
        <Mat color={PALETTE.stone} />
        <Ink />
      </RBox>
      <GableRoof width={1.45} depth={1.05} height={0.45} color={look.roof2} y={0.7} />
      {Array.from({ length: tents }, (_, i) => (
        <mesh key={`tent-${i.toString()}`} castShadow position={[-0.55 + i * 0.55, 0.28, 0.55]}>
          <coneGeometry args={[0.24, 0.56, 4]} />
          <Mat color={i % 2 ? '#f2e2bf' : look.roof} />
          <Ink thickness={0.03} />
        </mesh>
      ))}
      {/* Râtelier de lances. */}
      <group position={[0.8, 0, -0.2]}>
        {Array.from({ length: spears }, (_, i) => (
          <mesh key={`spear-${i.toString()}`} castShadow position={[0, 0.45, -0.3 + i * 0.12]}>
            <cylinderGeometry args={[0.02, 0.02, 0.9, 8]} />
            <Mat color={PALETTE.woodDark} />
          </mesh>
        ))}
      </group>
      <group position={[-0.7, 0, -0.55]}>
        <mesh position={[0, 0.9, 0]}>
          <cylinderGeometry args={[0.03, 0.03, 1.8, 12]} />
          <Mat color={PALETTE.woodDark} />
        </mesh>
        <mesh ref={flag} position={[0.22, 1.6, 0]}>
          <boxGeometry args={[0.42, 0.28, 0.02]} />
          <Mat color={look.roof} />
        </mesh>
      </group>
    </group>
  )
}

/** Rempart : pan de muraille crénelé entre deux tours, qui s'allonge avec le niveau. */
function Wall({ level }: { level: number }) {
  const look = useLook()
  const span = Math.min(1.8, 1 + level * 0.04)
  const merlons = Math.round(span / 0.3)
  const towerHeight = 1 + Math.min(level, 40) * 0.01
  return (
    <group>
      <RBox args={[span, 0.6, 0.35]} castShadow receiveShadow position={[0, 0.3, 0]}>
        <Mat color={PALETTE.stone} />
        <Ink />
      </RBox>
      {Array.from({ length: merlons }, (_, i) => (
        <RBox
          key={`merlon-${i.toString()}`}
          args={[0.16, 0.16, 0.37]}
          castShadow
          position={[-span / 2 + 0.15 + (i * (span - 0.3)) / Math.max(1, merlons - 1), 0.68, 0]}
        >
          <Mat color={PALETTE.stoneLight} />
        </RBox>
      ))}
      {[-1, 1].map((side) => (
        <group key={side} position={[(side * span) / 2, 0, 0]}>
          <mesh castShadow receiveShadow position={[0, towerHeight / 2, 0]}>
            <cylinderGeometry args={[0.28, 0.32, towerHeight, 16]} />
            <Mat color={PALETTE.stone} />
            <Ink />
          </mesh>
          <mesh castShadow position={[0, towerHeight + 0.22, 0]}>
            <coneGeometry args={[0.36, 0.45, 16]} />
            <Mat color={look.roof} />
            <Ink />
          </mesh>
        </group>
      ))}
      {/* Porte. */}
      <RBox args={[0.32, 0.4, 0.05]} position={[0, 0.2, 0.18]}>
        <Mat color={PALETTE.woodDark} />
      </RBox>
    </group>
  )
}
