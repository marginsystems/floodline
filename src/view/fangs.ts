import {
  BufferGeometry,
  Float32BufferAttribute,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
  type Material,
} from 'three'
import { hash, mix, smooth } from '../math.ts'
import type { Bite } from './mask.ts'

interface Row {
  points: Vector3[]
  half: number
  down: number
}

interface Swing {
  angle: number
  from: Vector3
  to: Vector3
}

const SIDES = 6
const RINGS = [0, 0.3, 0.65, 0.9, 1]
const UPPER = { low: 0.065, high: 0.145 }
const LOWER = { low: -0.01, high: 0.063 }
const IVORY = { u: 0.0715, root: 0.743, tip: 0.707 }
const ROOTED = 0.005
const grown = new WeakMap<BufferGeometry, BufferGeometry>()

function rowOf(source: BufferGeometry, band: { low: number; high: number }, down: number): [Row, number[]] {
  const at = source.getAttribute('position')
  const uv = source.getAttribute('uv')
  const ids: number[] = []
  const points: Vector3[] = []
  for (let i = 0; i < at.count; i++) {
    if (uv.getX(i) < band.low || uv.getX(i) > band.high || uv.getY(i) < 0.72 || uv.getY(i) > 0.9) continue
    ids.push(i)
    points.push(new Vector3().fromBufferAttribute(at, i))
  }
  return [{ points, half: Math.max(...points.map((p) => p.x)), down }, ids]
}

function swingOf(source: BufferGeometry, row: Row, ids: readonly number[]): Swing {
  const morph = source.morphAttributes.position?.[1]
  const from = new Vector3()
  const to = new Vector3()
  if (!morph) return { angle: 0, from, to }
  const ends = ids.map((id, i) => new Vector3().fromBufferAttribute(morph, id).add(row.points[i]))
  row.points.forEach((p, i) => {
    from.addScaledVector(p, 1 / ids.length)
    to.addScaledVector(ends[i], 1 / ids.length)
  })
  let cross = 0
  let dot = 0
  row.points.forEach((p, i) => {
    const [ay, az, by, bz] = [p.y - from.y, p.z - from.z, ends[i].y - to.y, ends[i].z - to.z]
    cross += ay * bz - az * by
    dot += ay * by + az * bz
  })
  return { angle: Math.atan2(cross, dot), from, to }
}

function rootAt({ points, half, down }: Row, share: number): Vector3 {
  const x = share * half * 0.94
  const near = points.filter((p) => Math.abs(p.x - x) < half * 0.16)
  const pool = near.length ? near : points
  const z = Math.max(...pool.map((p) => p.z))
  const edge = pool.map((p) => p.y * down)
  return new Vector3(x, Math.max(...edge) * down, z - 0.0025)
}

function grow(source: BufferGeometry, bite: Bite, head: number, jaw: number): BufferGeometry {
  const position: number[] = []
  const full: number[] = []
  const normal: number[] = []
  const uv: number[] = []
  const bones: number[] = []
  const weights: number[] = []
  const index: number[] = []
  const tooth = (row: Row, swing: Swing, bone: number, share: number, seed: number, length: number): void => {
    const root = rootAt(row, share)
    const wide = bite.wide * mix(0.8, 1.15, hash(seed, 2))
    const aside = (hash(seed, 3) - 0.5) * bite.crooked
    const inward = (hash(seed, 4) - 0.35) * bite.crooked * 0.6
    const first = position.length / 3
    const turn = new Vector3(Math.cos(share * 1.1), 0, -Math.sin(share * 1.1))
    const out = new Vector3(Math.sin(share * 1.1), 0, Math.cos(share * 1.1))
    for (const t of RINGS) {
      const thick = t === 1 ? 0.02 : bite.blunt ? mix(1, 0.72, t ** 3) : (1 - t) ** 0.72
      for (let k = 0; k < SIDES; k++) {
        const a = (k / SIDES) * Math.PI * 2
        const p = root
          .clone()
          .addScaledVector(turn, Math.cos(a) * wide * thick + aside * t * length)
          .addScaledVector(out, Math.sin(a) * wide * 0.7 * thick - inward * t * t * length)
        p.y += row.down * (t * length - ROOTED)
        const dy = p.y - swing.from.y
        const dz = p.z - swing.from.z
        const end = new Vector3(
          p.x + swing.to.x - swing.from.x,
          swing.to.y + dy * Math.cos(swing.angle) - dz * Math.sin(swing.angle),
          swing.to.z + dy * Math.sin(swing.angle) + dz * Math.cos(swing.angle),
        )
        const hidden = root.clone()
        hidden.y -= row.down * ROOTED * 2
        hidden.z -= 0.006
        position.push(...hidden.toArray())
        full.push(...end.sub(hidden).toArray())
        normal.push(
          turn.x * Math.cos(a) + out.x * Math.sin(a),
          row.down * 0.25,
          turn.z * Math.cos(a) + out.z * Math.sin(a),
        )
        uv.push(IVORY.u, mix(IVORY.root, IVORY.tip, t))
        bones.push(bone, 0, 0, 0)
        weights.push(1, 0, 0, 0)
      }
    }
    for (let r = 0; r + 1 < RINGS.length; r++)
      for (let k = 0; k < SIDES; k++) {
        const a = first + r * SIDES + k
        const b = first + r * SIDES + ((k + 1) % SIDES)
        const [c, d] = [a + SIDES, b + SIDES]
        if (row.down < 0) index.push(a, c, b, b, c, d)
        else index.push(a, b, c, b, d, c)
      }
  }
  const rows: [{ low: number; high: number }, number, number, number][] = [
    [UPPER, -1, head, bite.upper],
    [LOWER, 1, jaw, bite.lower],
  ]
  for (const [band, down, bone, length] of rows) {
    const [row, ids] = rowOf(source, band, down)
    if (!ids.length || length <= 0) continue
    const swing = swingOf(source, row, ids)
    for (let i = 0; i < bite.count; i++) {
      const seed = i + (down > 0 ? 40 : 0) + bite.seed * 97
      if (hash(seed, 6) < bite.missing) continue
      const share = bite.count > 1 ? (i / (bite.count - 1)) * 2 - 1 : 0
      const spread = share + ((hash(seed, 5) - 0.5) * bite.crooked) / bite.count
      const canine = 1 + bite.canine * smooth(0.22, 0, Math.abs(Math.abs(share) - 0.48))
      const size = length * canine * mix(1 - bite.uneven, 1, hash(seed, 1)) * mix(1, 0.6, Math.abs(share) ** 3)
      tooth(row, swing, bone, Math.min(1, Math.max(-1, spread)), seed, size)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(bones, 4))
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
  geometry.setIndex(index)
  const open = new Float32BufferAttribute(full, 3)
  open.name = 'scream'
  geometry.morphAttributes.position = [open]
  geometry.morphTargetsRelative = true
  return geometry
}

type Skull = Pick<SkinnedMesh, 'skeleton' | 'geometry' | 'bindMatrix'>

export function createFangs(head: Skull, bite: Bite, material: Material): SkinnedMesh {
  const { skeleton, geometry: source } = head
  const boneAt = (name: string): number => skeleton.bones.findIndex((bone) => bone.name === name)
  const geometry = grown.get(source) ?? grow(source, bite, boneAt('Head'), boneAt('Jaw'))
  grown.set(source, geometry)
  const mesh = new SkinnedMesh(geometry, material)
  mesh.bind(skeleton, head.bindMatrix)
  mesh.frustumCulled = false
  return mesh
}
