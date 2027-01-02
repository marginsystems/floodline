import { Quaternion, Vector3 } from 'three'
import { BONES, PARENT, type MoveBone } from '../src/view/bones.ts'

export interface Pose {
  turns: Quaternion[]
  hips: Vector3
}

interface Placed {
  at: Vector3
  turn: Quaternion
}

export type Frame = ReadonlyMap<MoveBone, Placed>
export type Rest = ReadonlyMap<string, Vector3>
export type Side = 'Left' | 'Right'
export const SIDES: readonly Side[] = ['Left', 'Right']
export const INWARD = 0.012

const ahead = new Vector3(0, 0, 1)
const index = new Map(BONES.map((bone, i) => [bone, i]))
export const own = (rest: Rest, bone: string): Vector3 => rest.get(bone) ?? new Vector3()
const turnOf = (pose: Pose, bone: MoveBone): Quaternion => pose.turns[index.get(bone) ?? 0]
export const placed = (frame: Frame, bone: MoveBone): Placed => {
  const found = frame.get(bone)
  if (!found) throw Error(`No ${bone}`)
  return found
}

export function spread(pose: Pose, rest: Rest): Frame {
  const frame = new Map<MoveBone, Placed>()
  BONES.forEach((bone, i) => {
    const parent = PARENT[bone]
    const above = parent && frame.get(parent)
    frame.set(
      bone,
      above
        ? {
            at: own(rest, bone).clone().applyQuaternion(above.turn).add(above.at),
            turn: above.turn.clone().multiply(pose.turns[i]),
          }
        : { at: pose.hips.clone(), turn: pose.turns[i].clone() },
    )
  })
  return frame
}

export function soles(frame: Frame, side: Side, rest: Rest): Vector3[] {
  const foot = placed(frame, `${side}Foot`)
  const toe = placed(frame, `${side}ToeBase`)
  const ball = own(rest, `${side}ToeBase`)
  const high =
    own(rest, 'Hips').y + own(rest, `${side}UpLeg`).y + own(rest, `${side}Leg`).y + own(rest, `${side}Foot`).y
  const under = (x: number, z: number): Vector3 => new Vector3(x, -high, z).applyQuaternion(foot.turn).add(foot.at)
  return [
    under(0, -0.055),
    under(ball.x, ball.z),
    new Vector3(0, -(high + ball.y), 0.085).applyQuaternion(toe.turn).add(toe.at),
  ]
}

export function inward(frame: Frame, side: Side): number {
  const hip = placed(frame, `${side}UpLeg`).at
  const knee = placed(frame, `${side}Leg`).at
  const ankle = placed(frame, `${side}Foot`).at
  const k = (knee.y - hip.y) / (ankle.y - hip.y)
  const off = knee.x - (hip.x + (ankle.x - hip.x) * k)
  return side === 'Left' ? -off : off
}

export function reachOf(rest: Rest, side: Side): number {
  return own(rest, `${side}Leg`).length() + own(rest, `${side}Foot`).length()
}

export function setFoot(pose: Pose, rest: Rest, side: Side, goal: Vector3, foot: Quaternion): void {
  const [thigh, shin, ankle] = [`${side}UpLeg`, `${side}Leg`, `${side}Foot`] as const
  const before = spread(pose, rest)
  const hip = placed(before, thigh).at
  const knee = placed(before, shin)
  const end = placed(before, ankle).at
  const a = own(rest, shin).length()
  const b = own(rest, ankle).length()
  const far = Math.min((a + b) * 0.9985, hip.distanceTo(goal))
  const up = hip.clone().sub(knee.at).normalize()
  const down = end.clone().sub(knee.at).normalize()
  const forth = ahead.clone().applyQuaternion(placed(before, thigh).turn)
  const axis = up.clone().cross(down)
  const plain = forth.clone().cross(up)
  if (axis.length() < 0.12) axis.lerp(plain.normalize().multiplyScalar(0.12), 1 - axis.length() / 0.12)
  axis.normalize()
  const open = Math.acos(Math.min(1, Math.max(-1, (a * a + b * b - far * far) / (2 * a * b))))
  const bent = new Quaternion().setFromAxisAngle(axis, open - up.angleTo(down)).multiply(knee.turn)
  const legTurn = placed(before, thigh).turn
  turnOf(pose, shin).copy(legTurn.clone().invert().multiply(bent))
  const mid = placed(spread(pose, rest), ankle).at
  const swing = new Quaternion().setFromUnitVectors(mid.sub(hip).normalize(), goal.clone().sub(hip).normalize())
  const pelvis = placed(before, 'Hips').turn
  const set = (by: Quaternion): void => {
    const now = placed(spread(pose, rest), thigh).turn
    turnOf(pose, thigh).copy(pelvis.clone().invert().multiply(by.clone().multiply(now)))
  }
  set(swing)
  const line = goal.clone().sub(hip).normalize()
  for (let i = 0; i < 4; i++) {
    const now = spread(pose, rest)
    const over = inward(now, side) - INWARD
    if (over <= 0) break
    const out = placed(now, shin).at.clone().sub(hip)
    const radius = out.addScaledVector(line, -out.dot(line)).length()
    if (radius < 1e-3) break
    const angle = Math.min(0.5, over / radius)
    const sign = side === 'Left' ? 1 : -1
    const tried = new Quaternion().setFromAxisAngle(line, -sign * angle)
    set(tried)
  }
  turnOf(pose, ankle).copy(placed(spread(pose, rest), shin).turn.clone().invert().multiply(foot))
}
