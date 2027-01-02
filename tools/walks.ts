import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Euler, Quaternion, Vector3 } from 'three'
import type { Cast } from '../src/sim/types.ts'
import { BONES, MOVE_RATE } from '../src/view/bones.ts'
import {
  inward,
  own,
  placed,
  reachOf,
  setFoot,
  SIDES,
  soles,
  spread,
  type Frame,
  type Pose,
  type Rest,
  type Side,
} from './legs.ts'
import { JOINT, locals, offsets, pack, readTake, type Take } from './take.ts'

interface Pick {
  cast: Cast
  gait: 'walk' | 'run'
  take: string
  rate: number
  least: number
  most: number
  from?: number
  frames?: number
}

interface Loop {
  at: number
  frames: number
  cost: number
}

const WALK = { least: 27, most: 44 }
const RUN = { least: 15, most: 25 }
const PICKS: readonly Pick[] = [
  { cast: 'nurse', gait: 'walk', take: 'nurse-walk-s4', rate: 1.1, ...WALK },
  { cast: 'clerk', gait: 'walk', take: 'clerk-walk-s2', rate: 1.15, ...WALK },
  { cast: 'elder', gait: 'walk', take: 'elder-walk-s3', rate: 1.25, ...WALK },
  { cast: 'guard', gait: 'walk', take: 'guard-walk-s2', rate: 1, ...WALK },
  { cast: 'hoodie', gait: 'walk', take: 'hoodie-walk-s2', rate: 1.1, ...WALK },
  { cast: 'courier', gait: 'walk', take: 'courier-walk-s3', rate: 1.25, ...WALK },
  { cast: 'lady', gait: 'walk', take: 'lady-walk-s4', rate: 1, ...WALK },
  { cast: 'worker', gait: 'walk', take: 'worker-walk-s2', rate: 1.25, ...WALK },
  { cast: 'stalker', gait: 'walk', take: 'stalker-walk-s1', rate: 1, ...WALK },
  { cast: 'nurse', gait: 'run', take: 'panic-run-s1', rate: 1.15, ...RUN },
  { cast: 'clerk', gait: 'run', take: 'panic-run-s2', rate: 1.05, ...RUN },
  { cast: 'elder', gait: 'run', take: 'elder-run-s2', rate: 1.2, least: 17, most: 32 },
  { cast: 'guard', gait: 'run', take: 'panic-run-s2', rate: 1.1, ...RUN },
  { cast: 'hoodie', gait: 'run', take: 'panic-run-s1', rate: 1.2, ...RUN },
  { cast: 'courier', gait: 'run', take: 'courier-run-s3', rate: 1.25, ...RUN },
  { cast: 'lady', gait: 'run', take: 'panic-run-s1', rate: 1.1, ...RUN },
  { cast: 'worker', gait: 'run', take: 'panic-run-s2', rate: 1, ...RUN },
  { cast: 'stalker', gait: 'run', take: 'stalker-run-s3', rate: 1.25, ...RUN },
]
const CONTACT = { walk: 0.03, run: 0.045 }
const UP = new Vector3(0, 1, 0)
const SLOWEST = 0.5
const GAZE = 0.05
const STEP = 1 / MOVE_RATE

const lengthOf = (take: Take): number =>
  take.at(0, JOINT.LeftUpLeg).distanceTo(take.at(0, JOINT.LeftLeg)) +
  take.at(0, JOINT.LeftLeg).distanceTo(take.at(0, JOINT.LeftFoot))

function read(take: Take, rest: Rest): Pose[] {
  const scale = reachOf(rest, 'Left') / lengthOf(take)
  return Array.from({ length: take.frames }, (_, f) => ({
    turns: locals(take, f, rest),
    hips: take.at(f, JOINT.Hips).multiplyScalar(scale),
  }))
}

const WATCHED = [
  'LeftLeg',
  'LeftFoot',
  'RightLeg',
  'RightFoot',
  'Spine2',
  'Head',
  'LeftForeArm',
  'RightForeArm',
] as const

function search(poses: readonly Pose[], rest: Rest, { least, most }: Pick): Loop[] {
  const frames = poses.map((pose) => spread(pose, rest))
  const from = (f: number, bone: (typeof WATCHED)[number]): Vector3 =>
    placed(frames[f], bone).at.clone().sub(poses[f].hips)
  const loops: Loop[] = []
  for (let at = 18; at + least + 2 < poses.length; at++)
    for (let n = least; n <= most && at + n + 2 < poses.length; n++) {
      const way = poses[at + n].hips.clone().sub(poses[at].hips)
      if (Math.hypot(way.x, way.z) < n * STEP * SLOWEST) continue
      let cost = 0
      for (const bone of WATCHED) {
        cost += from(at, bone).distanceTo(from(at + n, bone))
        const before = from(at + 1, bone).sub(from(at - 1, bone))
        cost += before.distanceTo(from(at + n + 1, bone).sub(from(at + n - 1, bone))) * 1.5
      }
      loops.push({ at, frames: n, cost: cost / WATCHED.length })
    }
  return loops.sort((a, b) => a.cost - b.cost)
}

function close(poses: readonly Pose[], { at, frames }: Loop): Pose[] {
  const first = poses[at]
  const last = poses[at + frames]
  const way = last.hips.clone().sub(first.hips)
  const heading = new Quaternion().setFromAxisAngle(UP, -Math.atan2(way.x, way.z))
  const fix = first.turns.map((turn, k) => last.turns[k].clone().invert().multiply(turn))
  const middle = new Vector3()
  const out = Array.from({ length: frames }, (_, i) => {
    const pose = poses[at + i]
    const share = i / frames
    const turns = pose.turns.map((turn, k) => turn.clone().multiply(new Quaternion().slerp(fix[k], share)))
    turns[0].premultiply(heading)
    const hips = pose.hips.clone().sub(first.hips).addScaledVector(way, -share).applyQuaternion(heading)
    hips.y = pose.hips.y - way.y * share
    middle.add(hips)
    return { turns, hips }
  })
  middle.divideScalar(frames)
  for (const pose of out) pose.hips.set(pose.hips.x - middle.x, pose.hips.y, pose.hips.z - middle.z)
  const facing = out.reduce((sum, pose) => {
    const z = new Vector3(0, 0, 1).applyQuaternion(pose.turns[0])
    return sum + Math.atan2(z.x, z.z)
  }, 0)
  const straight = new Quaternion().setFromAxisAngle(UP, (-facing / frames) * 0.7)
  for (const pose of out) pose.turns[0].premultiply(straight)
  return out
}

function level(poses: readonly Pose[], rest: Rest): void {
  const face = poses.map((pose) => new Vector3(0, 0, 1).applyQuaternion(placed(spread(pose, rest), 'Head').turn))
  const mean = (values: readonly number[]): number => values.reduce((sum, v) => sum + v, 0) / values.length
  const down = GAZE - mean(face.map((v) => Math.asin(-v.y)))
  const aside = -mean(face.map((v) => Math.atan2(v.x, v.z)))
  const half = new Quaternion().setFromEuler(new Euler(down / 2, aside / 2, 0, 'YXZ'))
  const [neck, head] = [BONES.indexOf('Neck'), BONES.indexOf('Head')]
  for (const pose of poses)
    for (const [bone, name] of [
      [neck, 'Neck'],
      [head, 'Head'],
    ] as const) {
      const now = placed(spread(pose, rest), name).turn
      const above = now.clone().multiply(pose.turns[bone].clone().invert())
      pose.turns[bone].copy(above.invert().multiply(half.clone().multiply(now)))
    }
}

function landing(frames: readonly Frame[], side: Side, rest: Rest, limit: number): { down: boolean[]; lands: number } {
  const n = frames.length
  const low = frames.map((frame) => Math.min(...soles(frame, side, rest).map((p) => p.y)))
  const floor = [...low].sort((a, b) => a - b)[Math.floor(n * 0.15)]
  const front = frames.map((frame) => placed(frame, `${side}Foot`).at.z)
  const down = low.map((y, i) => y < floor + limit && front[(i + 1) % n] < front[(i + n - 1) % n])
  let best = 0
  let lands = 0
  for (let i = 0; i < n; i++) {
    if (!down[i] || down[(i + n - 1) % n]) continue
    let long = 0
    while (long < n && down[(i + long) % n]) long++
    if (long > best) {
      best = long
      lands = i
    }
  }
  return { down: down.map((_, i) => (i - lands + n) % n < best), lands }
}

const lowest = (points: readonly Vector3[]): number =>
  points.reduce((best, p, i) => (p.y < points[best].y ? i : best), 0)

function plant(poses: Pose[], rest: Rest, gait: Pick['gait']): { speed: number; steps: number[]; moved: number } {
  const n = poses.length
  const limit = CONTACT[gait]
  const look = (): Frame[] => poses.map((pose) => spread(pose, rest))
  let frames = look()
  const feet = SIDES.map((side) => ({ side, ...landing(frames, side, rest, limit) }))
  const roll = (side: Side, i: number): number => {
    const a = soles(frames[i], side, rest)
    const b = soles(frames[(i + 1) % n], side, rest)
    const k = lowest(a)
    const m = lowest(b)
    return (b[k].z - a[k].z + b[m].z - a[m].z) / 2
  }
  const slides = feet.flatMap(({ side, down }) =>
    frames.flatMap((_, i) => (down[i] && down[(i + 1) % n] ? [-roll(side, i)] : [])),
  )
  const sorted = [...slides].sort((a, b) => a - b)
  const inner = sorted.slice(Math.floor(sorted.length * 0.2), Math.ceil(sorted.length * 0.8))
  const pace = inner.reduce((sum, v) => sum + v, 0) / inner.length
  let moved = 0
  const goals = feet.map(({ side, down, lands }) => {
    const long = down.filter(Boolean).length
    const shift: Vector3[] = Array.from({ length: n }, () => new Vector3())
    const held: Vector3[] = [new Vector3()]
    for (let j = 1; j < long; j++) {
      const i = (lands + j - 1) % n
      const a = soles(frames[i], side, rest)
      const b = soles(frames[(i + 1) % n], side, rest)
      const k = lowest(a)
      const m = lowest(b)
      const dx = (b[k].x - a[k].x + b[m].x - a[m].x) / 2
      held.push(new Vector3(held[j - 1].x - dx, 0, held[j - 1].z - pace - roll(side, i)))
    }
    const mean = held.reduce((sum, v) => sum.add(v), new Vector3()).divideScalar(long)
    held.forEach((v, j) => {
      const i = (lands + j) % n
      v.sub(mean)
      v.y = -Math.min(...soles(frames[i], side, rest).map((p) => p.y))
      shift[i].copy(v)
    })
    const swing = n - long
    for (let j = 0; j < swing; j++) {
      const i = (lands + long + j) % n
      const share = (j + 1) / (swing + 1)
      const eased = share * share * (3 - 2 * share)
      shift[i].lerpVectors(held[long - 1], held[0], eased)
      const low = Math.min(...soles(frames[i], side, rest).map((p) => p.y)) + shift[i].y
      if (low < 0.006) shift[i].y += 0.006 - low
    }
    moved = Math.max(moved, ...shift.map((v) => Math.hypot(v.x, v.z)))
    return frames.map((frame, i) => {
      const foot = placed(frame, `${side}Foot`)
      return { at: foot.at.clone().add(shift[i]), turn: foot.turn.clone() }
    })
  })
  const need = frames.map((_, i) =>
    Math.max(
      0,
      ...SIDES.map((side, s) => {
        const hip = placed(frames[i], `${side}UpLeg`).at
        const goal = goals[s][i].at
        const flat = Math.hypot(hip.x - goal.x, hip.z - goal.z)
        const long = reachOf(rest, side) * 0.9965
        return hip.y - goal.y - Math.sqrt(Math.max(0.01, long * long - flat * flat))
      }),
    ),
  )
  const wide = need.map((_, i) => Math.max(...[-3, -2, -1, 0, 1, 2, 3].map((k) => need[(i + k + n) % n])))
  const sink = wide.map((_, i) => [-3, -2, -1, 0, 1, 2, 3].reduce((sum, k) => sum + wide[(i + k + n) % n], 0) / 7)
  poses.forEach((pose, i) => (pose.hips.y -= sink[i]))
  SIDES.forEach((side, s) => poses.forEach((pose, i) => setFoot(pose, rest, side, goals[s][i].at, goals[s][i].turn)))
  frames = look()
  const start = feet[0].lands
  return { speed: pace * MOVE_RATE, steps: [0, ((feet[1].lands - start + n) % n) / n], moved }
}

function report(poses: readonly Pose[], rest: Rest): string {
  const frames = poses.map((pose) => spread(pose, rest))
  const knees = SIDES.map((side) => Math.max(...frames.map((frame) => inward(frame, side))) * 100)
  return `knees inward ${knees.map((v) => v.toFixed(1)).join(' / ')} cm`
}

function make(pick: Pick, folder: string, people: string): Record<string, unknown> {
  const rest = offsets(join(people, `${pick.cast}.glb`))
  const poses = read(readTake(join(folder, `${pick.take}.npz`)), rest)
  const loops = search(poses, rest, pick)
  if (!loops.length) throw Error(`${pick.take} never walks`)
  const found =
    pick.from === undefined ? loops[0] : (loops.find((l) => l.at === pick.from && l.frames === pick.frames) ?? loops[0])
  const closed = close(poses, found)
  const raw = report(closed, rest)
  if (pick.cast !== 'stalker') level(closed, rest)
  const { speed, steps, moved } = plant(closed, rest, pick.gait)
  const start = landing(
    closed.map((pose) => spread(pose, rest)),
    'Left',
    rest,
    CONTACT[pick.gait],
  ).lands
  const turned = [...closed.slice(start), ...closed.slice(0, start)]
  turned.push(turned[0])
  for (let i = 1; i < turned.length; i++)
    turned[i] = {
      hips: turned[i].hips,
      turns: turned[i].turns.map((turn, k) =>
        turn.dot(turned[i - 1].turns[k]) < 0 ? new Quaternion(-turn.x, -turn.y, -turn.z, -turn.w) : turn,
      ),
    }
  const high = own(rest, 'Hips').y
  console.log(
    `${pick.cast} ${pick.gait} ${pick.take} at ${found.at} for ${found.frames} cost ${found.cost.toFixed(3)} ` +
      `${speed.toFixed(2)} m/s ${(found.frames * STEP).toFixed(2)} s steps ${steps[1].toFixed(2)} feet moved ${(moved * 100).toFixed(1)} cm ` +
      `raw ${raw} now ${report(closed, rest)}`,
  )
  return {
    take: pick.take,
    duration: Number(((found.frames * STEP) / pick.rate).toFixed(4)),
    speed: Number((speed * pick.rate).toFixed(3)),
    steps: steps.map((at) => Number(at.toFixed(3))),
    frames: turned.length,
    turns: pack(turned.flatMap((pose) => pose.turns.flatMap((turn) => turn.toArray()))),
    shifts: pack(turned.flatMap(({ hips }) => [hips.x / high, hips.y / high - 1, hips.z / high])),
  }
}

const folder = process.argv[2]
if (!folder) throw Error('usage: node tools/walks.ts <folder with the takes>')
const root = resolve(import.meta.dirname, '..')
const walks: Partial<Record<Cast, Record<string, unknown>>> = {}
for (const pick of PICKS) {
  const entry = walks[pick.cast] ?? {}
  entry[pick.gait] = make(pick, folder, join(root, 'public/people'))
  walks[pick.cast] = entry
}
writeFileSync(join(root, 'src/generated/walks.json'), `${JSON.stringify(walks, null, 2)}\n`)
