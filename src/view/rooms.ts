import { Group } from 'three'
import { mix, smooth } from '../math.ts'
import { DOOR_LEAD, DOOR_Z } from '../sim/sides.ts'
import type { Visitor } from '../sim/types.ts'

export type Leaf = 'left' | 'right'

const HALF = 0.49
const FACE_X = 1.36
const HINGE_X = 1.49
const TOP = 2.13
const WIDE = 1.2
const CRACK = 0.12
const THROWN = 9

interface Box {
  x: number
  y: number
  z: number
}

export interface Doors {
  group: Group
  shut(): void
  swing(visitors: readonly Visitor[], dt: number): void
}

export function leafAt(corners: readonly Box[]): Leaf | null {
  for (const side of [-1, 1] as const)
    if (corners.every(({ x, y, z }) => x * side > FACE_X && y < TOP && Math.abs(z - DOOR_Z[side]) < HALF))
      return side < 0 ? 'left' : 'right'
  return null
}

export function ajar(age: number): number {
  const crack = smooth(0, 0.35, age + DOOR_LEAD) * CRACK
  return mix(crack, 1, smooth(0.45, 1.5, age + DOOR_LEAD))
}

export function createDoors(left: Group, right: Group): Doors {
  const group = new Group()
  const leaves = ([-1, 1] as const).map((side) => {
    const hinge = new Group()
    const inner = new Group()
    const z = DOOR_Z[side] - HALF + 0.01
    hinge.position.set(side * HINGE_X, 0, z)
    inner.position.set(-side * HINGE_X, 0, -z)
    if (side > 0) {
      inner.scale.z = -1
      inner.position.z = 2 * DOOR_Z[side] - z
    }
    inner.add(side < 0 ? left : right)
    hinge.add(inner)
    group.add(hinge)
    return { side, hinge, open: 0 }
  })
  return {
    group,
    shut() {
      for (const leaf of leaves) leaf.hinge.rotation.y = leaf.open = 0
    },
    swing(visitors, dt) {
      for (const leaf of leaves) {
        const most = leaf.open + THROWN * dt
        for (const v of visitors) if (v.side === leaf.side) leaf.open = Math.max(leaf.open, Math.min(most, ajar(v.age)))
        leaf.hinge.rotation.y = -leaf.side * leaf.open * WIDE
      }
    },
  }
}
