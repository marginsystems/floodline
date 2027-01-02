import { Vector3 } from 'three'
import { mix, smooth, wobble } from '../math.ts'
import { LANDED, PRY } from '../sim/assail.ts'
import { LEAF_SLIDE } from './levels.ts'

const HEAD_ROOM = { from: 0.05, to: 0.15 }
const FINGER = 0.018
const HEIGHTS = { left: -0.2, right: 0.02 }
const REACH_AT = PRY.slip - 0.86

export interface Grip {
  place: Vector3
  fingers: Vector3
  facing: Vector3
  curl: number
}

export function gapHalf(door: number): number {
  return door * LEAF_SLIDE
}

export function through(half: number): number {
  return smooth(HEAD_ROOM.from, HEAD_ROOM.to, half)
}

export function leaning(since: number): number {
  return smooth(1.1, 1.26, since)
}

export function faceInGap(half: number, t: number): { x: number; z: number } {
  const loose = Math.max(0, half - 0.1)
  return { x: wobble(t * 3, 4) * Math.min(0.03, loose), z: mix(-0.24, 0.06, through(half)) }
}

function wedged(half: number): number {
  return smooth(0.008, 0.03, half)
}

export function grasping(since: number): number {
  return smooth(REACH_AT, REACH_AT + 0.16, since) * (1 - smooth(PRY.slip - 0.22, PRY.slip - 0.04, since))
}

export function gripOnLeaf(left: boolean, half: number, height: number, t: number): Grip {
  const side = left ? 1 : -1
  const shiver = wobble(t * 16, side + 5) * 0.006
  const inside = wedged(half)
  return {
    place: new Vector3(
      side * Math.max(0.012, half - FINGER - 0.012),
      height + (left ? HEIGHTS.left : HEIGHTS.right) + shiver,
      mix(-0.26, -0.045, inside),
    ),
    fingers: new Vector3(side * 0.25, 0.12, 1),
    facing: new Vector3(side, 0, -0.1),
    curl: mix(0.1, 0.7, inside),
  }
}

export function clutch(t: number, height: number, amount: number): Grip {
  return {
    place: new Vector3(-0.1 + wobble(t * 5, 3) * 0.05, height - 0.3 + wobble(t * 6, 8) * 0.05, mix(-0.1, 0.62, amount)),
    fingers: new Vector3(0.12, 0.3, 1),
    facing: new Vector3(0, -1, 0.3),
    curl: 0.1 + 0.25 * Math.abs(wobble(t * 7, 2)),
  }
}

export function lunging(since: number, half: number): number {
  return smooth(LANDED - 0.02, LANDED + 0.04, since) * smooth(0.06, 0.24, half)
}
