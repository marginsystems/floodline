import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import { Quaternion, Vector3 } from 'three'
import type { Cast } from '../src/sim/types.ts'
import { BONES } from '../src/view/bones.ts'
import { unpack } from '../src/view/moves.ts'
import { BODIES } from '../src/view/people.ts'
import { STRIDES, walkOf } from '../src/view/walks.ts'
import { inward, INWARD, own, placed, SIDES, soles, spread, type Pose, type Rest } from '../tools/legs.ts'
import { offsets } from '../tools/take.ts'

const root = join(import.meta.dirname, '..')
const casts = Object.keys(BODIES) as Cast[]

interface Loop {
  name: string
  rest: Rest
  poses: Pose[]
  speed: number
  tick: number
}

const loops: Loop[] = casts.flatMap((cast) => {
  const rest = offsets(join(root, `public/people/${cast}.glb`))
  return STRIDES.flatMap((gait) => {
    const walk = walkOf(cast, gait)
    if (!walk) return []
    const turns = unpack(walk.turns)
    const shifts = unpack(walk.shifts)
    const high = own(rest, 'Hips').y
    const poses = Array.from({ length: walk.frames }, (_, f) => ({
      turns: BONES.map((_, k) => new Quaternion().fromArray(turns, (f * BONES.length + k) * 4).normalize()),
      hips: new Vector3(shifts[f * 3] * high, (1 + shifts[f * 3 + 1]) * high, shifts[f * 3 + 2] * high),
    }))
    return [{ name: `${cast} ${gait}`, rest, poses, speed: walk.speed, tick: walk.duration / (walk.frames - 1) }]
  })
})

test('everyone walks and runs on a recorded stride', () => {
  assert.equal(loops.length, casts.length * STRIDES.length)
  for (const cast of casts)
    for (const gait of STRIDES) assert.equal(BODIES[cast].clips[gait].speed, walkOf(cast, gait)?.speed)
})

test('no knee buckles inward', () => {
  for (const { name, rest, poses } of loops)
    for (const pose of poses)
      for (const side of SIDES) {
        const off = inward(spread(pose, rest), side)
        assert.ok(off < INWARD + 0.0005, `${name}: ${side} knee ${(off * 100).toFixed(1)} cm inward`)
      }
})

test('a foot on the floor moves back exactly as fast as the body moves on', () => {
  for (const { name, rest, poses, speed, tick } of loops)
    for (const side of SIDES) {
      const frames = poses.map((pose) => soles(spread(pose, rest), side, rest))
      let held = 0
      for (let i = 1; i < frames.length; i++) {
        const low = frames[i].reduce((best, p, k) => (p.y < frames[i][best].y ? k : best), 0)
        const [before, now] = [frames[i - 1][low], frames[i][low]]
        if (now.y > 0.004 || before.y > 0.004) continue
        held++
        const slip = Math.abs(now.z - before.z + speed * tick)
        assert.ok(slip < 0.02, `${name}: ${side} foot slips ${(slip * 1000).toFixed(0)} mm in frame ${i}`)
      }
      assert.ok(held >= 2, `${name}: ${side} foot never stands`)
    }
})

test('strides loop without a jump', () => {
  for (const { name, rest, poses } of loops) {
    const hands = poses.map((pose) => spread(pose, rest))
    const jump = (i: number, j: number): number =>
      Math.max(
        ...(['LeftFoot', 'RightFoot', 'LeftHand', 'RightHand', 'Head'] as const).map((bone) =>
          placed(hands[i], bone).at.distanceTo(placed(hands[j], bone).at),
        ),
      )
    assert.ok(jump(0, poses.length - 1) < 0.002, `${name} does not close`)
    for (let i = 1; i < poses.length; i++) assert.ok(jump(i - 1, i) < 0.3, `${name} jumps in frame ${i}`)
  }
})
