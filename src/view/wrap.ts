import { Vector3 } from 'three'

export interface Hold {
  place: Vector3
  fingers: Vector3
  facing: Vector3
  elbow: Vector3
}

const PALM = 0.062
const SKIN = 0.022

export const CURLS: Readonly<Record<string, readonly [number, number, number]>> = {
  Thumb: [0, 0.1, 0.15],
  Index: [0.85, 0.5, 0.2],
  Middle: [0.95, 0.5, 0.2],
  Ring: [1.02, 0.5, 0.2],
  Pinky: [1.05, 0.5, 0.2],
}

export function wrap(left: boolean, size: Vector3): Hold {
  const side = left ? 1 : -1
  const fingers = new Vector3(-0.1 * side, -0.7, 0.7).normalize()
  const facing = new Vector3(-0.95 * side, 0.3, 0)
  facing.addScaledVector(fingers, -facing.dot(fingers)).normalize()
  const place = new Vector3((side * size.x) / 2, -size.y / 2 + 0.026, 0)
  place.addScaledVector(fingers, -PALM).addScaledVector(facing, -SKIN)
  return { place, fingers, facing, elbow: new Vector3(0.25 * side, -0.4, -1) }
}

export function pocket(left: boolean, belly: Vector3): Hold {
  const side = left ? 1 : -1
  return {
    place: new Vector3(belly.x + side * 0.175, belly.y - 0.045, belly.z + 0.095),
    fingers: new Vector3(-0.93 * side, -0.33, 0.1).normalize(),
    facing: new Vector3(0, 0, -1),
    elbow: new Vector3(0.6 * side, -0.6, -0.45),
  }
}
