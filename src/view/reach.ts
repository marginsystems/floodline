import { Quaternion, Vector3, type Object3D } from 'three'

export interface Arm {
  shoulder: Object3D
  elbow: Object3D
  hand: Object3D
  index: Object3D
  middle: Object3D
  pinky: Object3D
  left: boolean
}

const UP = new Vector3(0, 1, 0)
const AHEAD = new Vector3(0, 0, 1)
const s = new Vector3()
const e = new Vector3()
const h = new Vector3()
const u = new Vector3()
const v = new Vector3()
const w = new Vector3()
const axis = new Vector3()
const turn = new Quaternion()
const parent = new Quaternion()
const back = new Quaternion()
const q0 = new Quaternion()
const q1 = new Quaternion()
const q2 = new Quaternion()
const pole = new Vector3()

function spin(node: Object3D, by: Quaternion): void {
  if (!node.parent) return
  node.parent.getWorldQuaternion(parent)
  back.copy(parent).invert()
  node.quaternion.premultiply(parent).premultiply(by).premultiply(back)
  node.updateMatrixWorld(true)
}

function around(from: Vector3, to: Vector3, line: Vector3): number {
  const a = u.copy(from).addScaledVector(line, -from.dot(line))
  const b = v.copy(to).addScaledVector(line, -to.dot(line))
  if (a.lengthSq() < 1e-8 || b.lengthSq() < 1e-8) return 0
  a.normalize()
  b.normalize()
  return Math.atan2(w.crossVectors(a, b).dot(line), a.dot(b))
}

function bend(arm: Arm, target: Vector3, pole: Vector3): void {
  const { shoulder, elbow, hand } = arm
  shoulder.getWorldPosition(s)
  elbow.getWorldPosition(e)
  hand.getWorldPosition(h)
  const upper = s.distanceTo(e)
  const fore = e.distanceTo(h)
  const far = Math.min((upper + fore) * 0.995, Math.max(Math.abs(upper - fore) + 0.01, s.distanceTo(target)))
  const wanted = Math.acos(Math.min(1, Math.max(-1, (upper * upper + fore * fore - far * far) / (2 * upper * fore))))
  u.subVectors(s, e).normalize()
  v.subVectors(h, e).normalize()
  const now = Math.acos(Math.min(1, Math.max(-1, u.dot(v))))
  axis.crossVectors(u, v)
  if (axis.lengthSq() < 1e-6) axis.crossVectors(u, pole)
  axis.normalize()
  spin(elbow, turn.setFromAxisAngle(axis, wanted - now))

  hand.getWorldPosition(h)
  u.subVectors(h, s).normalize()
  v.subVectors(target, s).normalize()
  spin(shoulder, turn.setFromUnitVectors(u, v))

  elbow.getWorldPosition(e)
  axis.subVectors(target, s).normalize()
  spin(shoulder, turn.setFromAxisAngle(axis, around(h.subVectors(e, s), pole, axis)))
}

function flatten(arm: Arm, fingers: Vector3, facing: Vector3): void {
  const { hand, index, middle, pinky, left } = arm
  hand.getWorldPosition(h)
  middle.getWorldPosition(e)
  spin(hand, turn.setFromUnitVectors(u.subVectors(e, h).normalize(), v.copy(fingers).normalize()))
  index.getWorldPosition(s)
  pinky.getWorldPosition(e)
  s.sub(h)
  e.sub(h)
  const palm = left ? axis.crossVectors(e, s) : axis.crossVectors(s, e)
  const from = h.copy(palm)
  const line = s.copy(fingers).normalize()
  spin(hand, turn.setFromAxisAngle(line, around(from, facing, line)))
}

export function palmTo(
  arm: Arm,
  target: Vector3,
  weight: number,
  fingers: Vector3 = UP,
  facing: Vector3 = AHEAD,
  elbow?: Vector3,
): void {
  if (weight <= 0) return
  q0.copy(arm.shoulder.quaternion)
  q1.copy(arm.elbow.quaternion)
  q2.copy(arm.hand.quaternion)
  const side = arm.left ? 1 : -1
  if (elbow) pole.copy(elbow)
  else if (fingers.y < 0) pole.set(-0.3 * side, 0, -1)
  else pole.set(0.6 * side, -1, -0.25)
  bend(arm, target, pole)
  flatten(arm, fingers, facing)
  if (weight >= 1) return
  arm.shoulder.quaternion.copy(q0.slerp(arm.shoulder.quaternion, weight))
  arm.elbow.quaternion.copy(q1.slerp(arm.elbow.quaternion, weight))
  arm.hand.quaternion.copy(q2.slerp(arm.hand.quaternion, weight))
  arm.shoulder.updateMatrixWorld(true)
}
