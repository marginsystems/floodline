import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { BONES, MOVE_RATE, PARENT, type MoveBone } from '../src/view/bones.ts'

interface Pick {
  name: string
  take: string
  from: number
  to: number
  loop: number
}

const PICKS: readonly Pick[] = [
  { name: 'slam', take: 'claw-glass-s1', from: 1.9, to: 4.5, loop: 0.3 },
  { name: 'pry', take: 'pry-pull-s4', from: 0.95, to: 4.6, loop: 0 },
  { name: 'grab', take: 'grab-bite-s1', from: 2.5, to: 4.5, loop: 0 },
]

const JOINT: Readonly<Record<MoveBone, number>> = {
  Hips: 0,
  Spine: 1,
  Spine1: 2,
  Spine2: 3,
  Neck: 4,
  Head: 6,
  LeftShoulder: 11,
  LeftArm: 12,
  LeftForeArm: 13,
  LeftHand: 14,
  RightShoulder: 39,
  RightArm: 40,
  RightForeArm: 41,
  RightHand: 42,
  LeftUpLeg: 67,
  LeftLeg: 68,
  LeftFoot: 69,
  LeftToeBase: 70,
  RightUpLeg: 72,
  RightLeg: 73,
  RightFoot: 74,
  RightToeBase: 75,
}
const LIMBS: Readonly<Partial<Record<MoveBone, readonly [MoveBone, MoveBone]>>> = {
  LeftArm: ['LeftArm', 'LeftForeArm'],
  LeftForeArm: ['LeftForeArm', 'LeftHand'],
  LeftHand: ['LeftForeArm', 'LeftHand'],
  RightArm: ['RightArm', 'RightForeArm'],
  RightForeArm: ['RightForeArm', 'RightHand'],
  RightHand: ['RightForeArm', 'RightHand'],
  LeftUpLeg: ['LeftUpLeg', 'LeftLeg'],
  LeftLeg: ['LeftLeg', 'LeftFoot'],
  RightUpLeg: ['RightUpLeg', 'RightLeg'],
  RightLeg: ['RightLeg', 'RightFoot'],
}
const JOINTS = 77

interface Take {
  frames: number
  at(frame: number, joint: number): Vector3
  turn(frame: number, joint: number): Quaternion
}

function unzip(file: Buffer): Map<string, Buffer> {
  const end = file.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
  const out = new Map<string, Buffer>()
  let at = file.readUInt32LE(end + 16)
  for (let i = 0; i < file.readUInt16LE(end + 10); i++) {
    const method = file.readUInt16LE(at + 10)
    const size = file.readUInt32LE(at + 20)
    const name = file.readUInt16LE(at + 28)
    const local = file.readUInt32LE(at + 42)
    const start = local + 30 + file.readUInt16LE(local + 26) + file.readUInt16LE(local + 28)
    const data = file.subarray(start, start + size)
    out.set(file.toString('utf8', at + 46, at + 46 + name), method ? inflateRawSync(data) : data)
    at += 46 + name + file.readUInt16LE(at + 30) + file.readUInt16LE(at + 32)
  }
  return out
}

function floats(npy: Buffer | undefined): Float32Array {
  if (!npy) throw Error('The take is incomplete')
  const head = npy[6] === 1 ? 10 + npy.readUInt16LE(8) : 12 + npy.readUInt32LE(8)
  if (!npy.toString('latin1', 10, head).includes("'<f4'")) throw Error('The take is not in 32 bit floats')
  return new Float32Array(new Uint8Array(npy.subarray(head)).buffer)
}

function readTake(path: string): Take {
  const parts = unzip(readFileSync(path))
  const places = floats(parts.get('posed_joints.npy'))
  const turns = floats(parts.get('global_rot_mats.npy'))
  return {
    frames: places.length / (JOINTS * 3),
    at: (frame, joint) => new Vector3().fromArray(places, (frame * JOINTS + joint) * 3),
    turn(frame, joint) {
      const m = turns.subarray((frame * JOINTS + joint) * 9, (frame * JOINTS + joint) * 9 + 9)
      const turn = new Matrix4().set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1)
      return new Quaternion().setFromRotationMatrix(turn)
    },
  }
}

interface GlbNode {
  name?: string
  translation?: number[]
}

function offsets(path: string): Map<string, Vector3> {
  const file = readFileSync(path)
  const text = file.toString('utf8', 20, 20 + file.readUInt32LE(12))
  const { nodes } = JSON.parse(text) as { nodes: GlbNode[] }
  return new Map(nodes.map(({ name = '', translation = [0, 0, 0] }) => [name, new Vector3().fromArray(translation)]))
}

function locals(take: Take, frame: number, rest: ReadonlyMap<string, Vector3>): Quaternion[] {
  const world = new Map<MoveBone, Quaternion>()
  return BONES.map((bone) => {
    const joint = JOINT[bone]
    const turn = take.turn(frame, joint)
    const limb = LIMBS[bone]
    const own = limb && rest.get(limb[1])
    if (limb && own) {
      const along = take.at(0, JOINT[limb[1]]).sub(take.at(0, JOINT[limb[0]]))
      along.applyQuaternion(take.turn(0, JOINT[limb[0]]).invert()).normalize()
      turn.multiply(new Quaternion().setFromUnitVectors(own.clone().normalize(), along))
    }
    world.set(bone, turn)
    const parent = PARENT[bone]
    const above = parent && world.get(parent)
    return above ? above.clone().invert().multiply(turn) : turn.clone()
  })
}

function pack(values: readonly number[]): string {
  return Buffer.from(Int16Array.from(values, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767)).buffer).toString(
    'base64',
  )
}

function cut(pick: Pick, folder: string, rest: ReadonlyMap<string, Vector3>): Record<string, unknown> {
  const take = readTake(join(folder, `${pick.take}.npz`))
  const [first, last] = [Math.round(pick.from * MOVE_RATE), Math.round(pick.to * MOVE_RATE)]
  if (last >= take.frames) throw Error(`${pick.take} has only ${take.frames} frames`)
  const count = last - first + 1
  const poses = Array.from({ length: count }, (_, i) => locals(take, first + i, rest))
  const stand = take.at(0, 0).y
  const paths = Array.from({ length: count }, (_, i) => take.at(first + i, 0))
  const middle = paths.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(count)
  const shifts = paths.map((p) => new Vector3(p.x - middle.x, p.y - stand, p.z - middle.z).divideScalar(stand))
  const seam = Math.round(pick.loop * MOVE_RATE)
  const frames = count - seam
  for (let i = 0; i < seam; i++) {
    const share = (i + 1) / (seam + 1)
    poses[i] = poses[i].map((turn, k) => poses[frames + i][k].clone().slerp(turn, share))
    shifts[i] = shifts[frames + i].clone().lerp(shifts[i], share)
  }
  const turns = poses.slice(0, frames)
  if (seam) turns.push(poses[0])
  const moves = shifts.slice(0, frames)
  if (seam) moves.push(shifts[0])
  for (let i = 1; i < turns.length; i++)
    turns[i].forEach((turn, k) => {
      if (turn.dot(turns[i - 1][k]) < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w)
    })
  return {
    take: pick.take,
    frames: turns.length,
    turns: pack(turns.flatMap((pose) => pose.flatMap((turn) => turn.toArray()))),
    shifts: pack(moves.flatMap((p) => p.toArray())),
  }
}

const folder = process.argv[2]
if (!folder) throw Error('usage: node tools/moves.ts <folder with the takes>')
const root = resolve(import.meta.dirname, '..')
const rest = offsets(join(root, 'public/people/clerk.glb'))
const moves = Object.fromEntries(PICKS.map((pick) => [pick.name, cut(pick, folder, rest)]))
writeFileSync(join(root, 'src/generated/moves.json'), `${JSON.stringify(moves, null, 2)}\n`)
