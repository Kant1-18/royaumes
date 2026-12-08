'use client'
import { Ink, Mat, PALETTE, RBox } from './kit'

/**
 * Modèles des biens du jeu : ressources du Village (bois, pierre, or, nourriture, fer) et objets de la Forge.
 * Ils sont partagés par les scènes de la Forge et du Marché.
 */

/** Nombre de pièces affichées pour une quantité : quelques pièces suffisent à la suggérer. */
export const piecesFor = (amount: number) => Math.max(1, Math.min(6, Math.ceil(amount / 25)))

/** Bien quelconque : une pile de ressource ou un objet forgé, selon son identifiant. */
export function GoodModel({ kind, amount = 1 }: { kind: string; amount?: number }) {
  if (kind === 'wood') return <Logs count={piecesFor(amount)} />
  if (kind === 'stone') return <Blocks count={piecesFor(amount)} />
  if (kind === 'gold') return <Coins count={piecesFor(amount)} />
  if (kind === 'food') return <Sacks count={piecesFor(amount)} />
  if (kind === 'iron') return <Ingots count={piecesFor(amount)} />
  return <ItemModel kind={kind} />
}

/** Rondins empilés en pyramide. */
function Logs({ count }: { count: number }) {
  const slots: [number, number][] = [
    [-0.13, 0],
    [0, 0],
    [0.13, 0],
    [-0.065, 1],
    [0.065, 1],
    [0, 2],
  ]
  return (
    <group>
      {slots.slice(0, count).map(([x, row]) => (
        <mesh
          key={`${x}-${row}`}
          castShadow
          position={[x, 0.06 + row * 0.11, 0]}
          rotation={[Math.PI / 2, 0, 0]}
        >
          <cylinderGeometry args={[0.06, 0.06, 0.34, 14]} />
          <Mat color={row % 2 ? '#d99a55' : PALETTE.wood} />
        </mesh>
      ))}
    </group>
  )
}

/** Blocs de pierre taillée. */
function Blocks({ count }: { count: number }) {
  const slots: [number, number, number][] = [
    [-0.1, 0, -0.06],
    [0.1, 0, 0.04],
    [0, 0, 0.14],
    [0, 1, 0],
    [-0.08, 1, 0.1],
    [0.04, 2, 0.05],
  ]
  return (
    <group>
      {slots.slice(0, count).map(([x, row, z]) => (
        <RBox
          key={`${x}-${row}-${z}`}
          args={[0.16, 0.12, 0.16]}
          castShadow
          position={[x, 0.06 + row * 0.12, z]}
        >
          <Mat color={row % 2 ? PALETTE.rock : '#c3c9d8'} />
        </RBox>
      ))}
    </group>
  )
}

/** Piles de pièces d'or. */
function Coins({ count }: { count: number }) {
  const stacks = [
    [-0.1, 0],
    [0.08, 0.06],
    [-0.02, -0.1],
  ]
  return (
    <group>
      {Array.from({ length: count }, (_, i) => {
        const [x, z] = stacks[i % stacks.length]
        const level = Math.floor(i / stacks.length)
        return (
          <mesh key={`${x}-${z}-${level}`} castShadow position={[x, 0.025 + level * 0.05, z]}>
            <cylinderGeometry args={[0.07, 0.07, 0.045, 20]} />
            <Mat color={PALETTE.gold} emissive={PALETTE.gold} emissiveIntensity={0.25} />
          </mesh>
        )
      })}
    </group>
  )
}

/** Sacs de grain, ventrus et noués. */
function Sacks({ count }: { count: number }) {
  const slots: [number, number, number][] = [
    [-0.1, 0, 0],
    [0.1, 0, 0.03],
    [0, 0, -0.12],
    [-0.04, 1, -0.02],
    [0.08, 1, -0.06],
    [0.02, 2, -0.04],
  ]
  return (
    <group>
      {slots.slice(0, count).map(([x, row, z]) => (
        <group key={`${x}-${row}-${z}`} position={[x, 0.08 + row * 0.12, z]}>
          <mesh castShadow scale={[1, 0.85, 1]}>
            <sphereGeometry args={[0.09, 16, 12]} />
            <Mat color={row % 2 ? '#e3c98d' : '#d6b876'} />
          </mesh>
          <mesh position={[0, 0.08, 0]}>
            <coneGeometry args={[0.035, 0.06, 10]} />
            <Mat color={PALETTE.gold} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

/** Lingots de fer croisés en pile. */
function Ingots({ count }: { count: number }) {
  return (
    <group>
      {Array.from({ length: count }, (_, i) => {
        const row = Math.floor(i / 2)
        const across = row % 2 === 1
        const offset = (i % 2 ? 1 : -1) * 0.06
        return (
          <RBox
            key={`ingot-${i.toString()}`}
            args={[0.24, 0.07, 0.1]}
            castShadow
            position={[across ? 0 : offset, 0.035 + row * 0.075, across ? offset : 0]}
            rotation={[0, across ? Math.PI / 2 : 0, 0]}
          >
            <Mat color={PALETTE.iron} metalness={0.7} roughness={0.35} />
          </RBox>
        )
      })}
    </group>
  )
}

/** Objet forgé, debout, d'une hauteur d'environ 0,6. */
export function ItemModel({ kind, glow = 0 }: { kind: string; glow?: number }) {
  // La lueur colore le métal pendant la fabrication : du rouge braise à la couleur finale.
  const metal = (base: string) => (
    <Mat color={base} metalness={0.7} emissive={PALETTE.ember} emissiveIntensity={glow * 1.4} />
  )
  if (kind === 'axe') {
    return (
      <group rotation={[0, 0, 0.15]}>
        <mesh castShadow position={[0, 0.28, 0]}>
          <cylinderGeometry args={[0.025, 0.03, 0.56, 12]} />
          <Mat color={PALETTE.woodDark} />
        </mesh>
        <mesh
          castShadow
          position={[0.09, 0.48, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[1, 0.35, 1]}
        >
          <cylinderGeometry args={[0.12, 0.12, 0.1, 24, 1, false, Math.PI / 2, Math.PI]} />
          {metal('#dfe6ef')}
          <Ink thickness={0.012} />
        </mesh>
      </group>
    )
  }
  if (kind === 'pickaxe') {
    return (
      <group>
        <mesh castShadow position={[0, 0.28, 0]}>
          <cylinderGeometry args={[0.025, 0.03, 0.56, 12]} />
          <Mat color={PALETTE.woodDark} />
        </mesh>
        <mesh castShadow position={[0, 0.52, 0]} rotation={[0, 0, Math.PI / 2]}>
          <torusGeometry args={[0.2, 0.03, 10, 24, Math.PI * 0.8]} />
          {metal('#c8d0dc')}
          <Ink thickness={0.012} />
        </mesh>
      </group>
    )
  }
  if (kind === 'shield') {
    return (
      <group position={[0, 0.3, 0]}>
        <mesh castShadow rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.24, 0.24, 0.06, 32]} />
          <Mat color="#e2463f" emissive={PALETTE.ember} emissiveIntensity={glow} />
          <Ink thickness={0.012} />
        </mesh>
        <mesh position={[0, 0, 0.035]}>
          <torusGeometry args={[0.2, 0.025, 8, 32]} />
          {metal(PALETTE.gold)}
        </mesh>
        <mesh position={[0, 0, 0.04]}>
          <sphereGeometry args={[0.06, 16, 12]} />
          {metal(PALETTE.gold)}
        </mesh>
      </group>
    )
  }
  if (kind === 'sword') {
    return (
      <group>
        <RBox args={[0.07, 0.42, 0.025]} castShadow position={[0, 0.38, 0]}>
          {metal('#eef3fa')}
          <Ink thickness={0.012} />
        </RBox>
        <RBox args={[0.22, 0.05, 0.05]} position={[0, 0.16, 0]}>
          <Mat color={PALETTE.gold} metalness={0.7} />
        </RBox>
        <mesh position={[0, 0.07, 0]}>
          <cylinderGeometry args={[0.025, 0.025, 0.14, 10]} />
          <Mat color={PALETTE.woodDark} />
        </mesh>
        <mesh position={[0, -0.01, 0]}>
          <sphereGeometry args={[0.035, 12, 8]} />
          <Mat color={PALETTE.gold} metalness={0.7} />
        </mesh>
      </group>
    )
  }
  if (kind === 'crown') {
    return (
      <group position={[0, 0.12, 0]}>
        <mesh castShadow>
          <cylinderGeometry args={[0.17, 0.15, 0.14, 32, 1, true]} />
          <Mat
            color={PALETTE.gold}
            emissive={glow > 0 ? PALETTE.ember : PALETTE.gold}
            emissiveIntensity={glow > 0 ? glow : 0.25}
          />
          <Ink thickness={0.012} />
        </mesh>
        {[0, 1, 2, 3, 4].map((i) => {
          const angle = (i / 5) * Math.PI * 2
          return (
            <group key={i} position={[Math.cos(angle) * 0.16, 0.1, Math.sin(angle) * 0.16]}>
              <mesh>
                <coneGeometry args={[0.04, 0.1, 12]} />
                <Mat color={PALETTE.gold} />
              </mesh>
              <mesh position={[0, 0.07, 0]}>
                <sphereGeometry args={[0.025, 10, 8]} />
                <Mat
                  color={i % 2 ? '#ff5a7a' : '#5ad1ff'}
                  emissive={i % 2 ? '#ff5a7a' : '#5ad1ff'}
                  emissiveIntensity={0.5}
                />
              </mesh>
            </group>
          )
        })}
      </group>
    )
  }
  return (
    <mesh position={[0, 0.15, 0]}>
      <icosahedronGeometry args={[0.12, 2]} />
      <Mat color="#cccccc" />
    </mesh>
  )
}
