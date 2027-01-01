import assert from 'node:assert/strict'
import test from 'node:test'
import { createReporter } from '../src/arcade.ts'
import { droneFor, thunderAfter, trimFor } from '../src/audio.ts'
import { createWorld } from '../src/sim/world.ts'

test('only better scores and final scores reach the leaderboard', () => {
  const sent: [number, boolean][] = []
  const report = createReporter(() => ({ score: (value, options) => sent.push([value, options.checkpoint]) }))
  report(0, true)
  report(100, false)
  report(100, false)
  report(250, false)
  report(250, true)
  assert.deepEqual(sent, [
    [100, true],
    [250, true],
    [250, false],
  ])
})

test('a missing or broken leaderboard does not stop the game', () => {
  createReporter(() => undefined)(100, true)
  createReporter(() => ({}))(100, true)
})

test('quiet sounds are raised and loud ones lowered', () => {
  assert.ok(trimFor(new Float32Array(100).fill(0.01)) > 5)
  assert.ok(trimFor(new Float32Array(100).fill(0.5)) < 0.5)
  assert.equal(trimFor(new Float32Array(100)), 1)
})

test('nearer lightning is followed sooner and louder by thunder', () => {
  const near = thunderAfter(1)
  const far = thunderAfter(0.2)
  assert.ok(near.delay > 0 && near.delay < far.delay)
  assert.ok(near.gain > far.gain)
})

test('the drone grows on the way down and stops on the ground floor', () => {
  const world = createWorld(1)
  assert.equal(droneFor(world).gain, 0)
  const at = (index: number): number => droneFor({ ...world, phase: 'open', index }).gain
  assert.ok(at(0) > 0 && at(8) > at(0) && at(17) > at(8))
  assert.equal(droneFor({ ...world, phase: 'exiting', index: 18 }).gain, 0)
})
