import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import people from '../src/generated/people.json' with { type: 'json' }
import { pilot } from '../src/sim/pilot.ts'
import { PEOPLE } from '../src/sim/route.ts'
import type { Cast, Gait, Gaits, Stride } from '../src/sim/types.ts'
import { createWorld, step } from '../src/sim/world.ts'
import { createBlend } from '../src/view/blend.ts'

interface Gltf {
  nodes: { name?: string }[]
  animations: { name?: string }[]
  materials: { name?: string }[]
}

const root = join(import.meta.dirname, '..')
const cast: Cast[] = [...PEOPLE, 'stalker']

function gltf(name: string): Gltf {
  const bytes = readFileSync(join(root, `public/people/${name}.glb`))
  const length = bytes.readUInt32LE(12)
  return JSON.parse(bytes.subarray(20, 20 + length).toString()) as Gltf
}

test('every character ships a rig with all six clips', () => {
  for (const name of cast) {
    const file = gltf(name)
    const clips = file.animations.map((clip) => clip.name)
    for (const clip of ['walk', 'run', 'creep', 'idle', 'knock', 'lunge'])
      assert.ok(clips.includes(clip), `${name} lacks ${clip}`)
    const nodes = file.nodes.map((node) => node.name)
    for (const bone of ['Hips', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftForeArm', 'RightHand', 'LeftFoot'])
      assert.ok(nodes.includes(bone), `${name} lacks ${bone}`)
  }
})

test('every resident has a portrait and every character a horror face', () => {
  for (const name of cast) assert.ok(statSync(join(root, `public/people/${name}_dread.webp`)).size > 500)
  for (const name of PEOPLE) {
    assert.ok(statSync(join(root, `public/people/${name}_face.webp`)).size > 500)
    assert.ok(gltf(name).materials.some((m) => m.name?.endsWith('_head')))
  }
})

test('walks differ between residents and stay in a believable range', () => {
  const cycles = new Set<string>()
  for (const name of cast) {
    const { walk, run, creep } = people[name].clips
    assert.ok(walk.speed > 0.6 && walk.speed < 2.4, `${name} walks at ${walk.speed}`)
    assert.ok(run.speed > walk.speed, `${name} runs slower than it walks`)
    assert.ok(creep.speed > 0.4)
    cycles.add(`${walk.speed.toFixed(2)}/${walk.duration.toFixed(2)}`)
  }
  assert.ok(cycles.size >= 7)
})

test('rides with the measured gaits can be won', () => {
  const stride = (clip: { speed: number; duration: number; steps: number[] }): Stride => ({
    speed: clip.speed,
    cycle: clip.speed * clip.duration,
    steps: clip.steps,
  })
  const of = (name: Cast): Record<Gait, Stride> => {
    const { walk, run, creep } = people[name].clips
    return { walk: stride(walk), run: stride(run), creep: stride(creep) }
  }
  const gaits = Object.fromEntries(cast.map((name) => [name, of(name)])) as Gaits
  for (let seed = 1; seed <= 8; seed++) {
    const world = createWorld(seed, gaits)
    for (let i = 0; i < 60 * 600 && world.phase !== 'escaped' && world.phase !== 'dead'; i++)
      step(world, pilot(world, 0.9))
    assert.equal(world.phase, 'escaped', `seed ${seed}`)
    assert.equal(world.saved.length, world.savable)
  }
})

test('clip weights always sum to one, also when a blend is interrupted', () => {
  const blend = createBlend(['a', 'b', 'c'], 'a')
  for (let i = 0; i < 90; i++) {
    blend.toward(i < 5 ? 'b' : 'c', 10, 1 / 60)
    const total = [...blend.weights.values()].reduce((sum, w) => sum + w, 0)
    assert.ok(Math.abs(total - 1) < 1e-6)
  }
  assert.equal(blend.weights.get('c'), 1)
  blend.snap('b')
  assert.equal(blend.weights.get('b'), 1)
})
