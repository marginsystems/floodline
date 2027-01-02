import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Vector3 } from 'three'
import { MOVE_RATE } from '../src/view/bones.ts'
import { locals, offsets, pack, readTake } from './take.ts'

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
