import assert from 'node:assert/strict'
import test from 'node:test'
import { createReporter } from '../src/arcade.ts'
import { trimFor } from '../src/audio.ts'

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
