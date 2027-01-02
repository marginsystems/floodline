import assert from 'node:assert/strict'
import test from 'node:test'
import people from '../src/generated/people.json' with { type: 'json' }
import { HALT_Z } from '../src/sim/world.ts'
import {
  BLACKOUT_AT,
  blows,
  gapToLens,
  lifted,
  MOUTH_DEPTH,
  onPane,
  palmOnGlass,
  POUNDING,
} from '../src/view/assault.ts'
import { pressure, PRINT_TALL, PRINT_WIDE } from '../src/view/handprint.ts'

const bodies = Object.entries(people)
const sides = [-1, 1]

test('both hands land at least once on a shut door, always on a sounding blow', () => {
  for (const [name, { clips }] of bodies) {
    const { duration, hits } = clips.knock
    for (const left of [true, false]) {
      const times = blows(clips.knock, left)
      assert.ok(times.length > 0, name)
      for (const at of times) {
        assert.ok(at < POUNDING, name)
        assert.ok(hits.some((hit) => Math.abs(((at / duration) % 1) - hit) < 1e-6) || times.length === 1, name)
      }
    }
  }
})

test('a hand lies still on the glass at a blow and swings back between two', () => {
  const times = [0.2, 0.9]
  assert.equal(lifted(0, times), 1)
  assert.equal(lifted(0.2, times), 0)
  assert.equal(lifted(0.4, times), 0)
  assert.ok(lifted(0.8, times) > 0.95)
  assert.equal(lifted(0.9, times), 0)
  assert.equal(lifted(3, times), 0)
})

test('hands land on the glass and behind it for every body and both windows', () => {
  for (const [name, { height }] of bodies)
    for (const side of sides)
      for (const left of [true, false]) {
        const palm = palmOnGlass(side, left, height * 0.9, 0)
        assert.ok(onPane(palm.x, palm.y), `${name} ${side} ${left}`)
        assert.ok(palm.z < 0 && palm.z > HALT_Z, name)
        assert.ok(palmOnGlass(side, left, height * 0.9, 1).z < palm.z, name)
      }
})

test('the steel between and around the windows takes no print', () => {
  assert.equal(onPane(0, 1.4), false)
  assert.equal(onPane(0.3, 0.2), false)
  assert.equal(onPane(-0.3, 1.4), true)
})

test('a print looks like a hand: four fingers and a thumb on one side', () => {
  const runs = (y: number): number => {
    let count = 0
    let inside = false
    for (let x = -PRINT_WIDE / 2; x < PRINT_WIDE / 2; x += 0.0005) {
      const wet = Math.max(...[-0.002, 0, 0.002].map((dy) => pressure(x, y + dy, 3))) > 0
      if (wet && !inside) count++
      inside = wet
    }
    return count
  }
  assert.equal(runs(0.07), 4)
  const column = (x: number): number =>
    Array.from({ length: 30 }, (_, i) => pressure(x, -0.03 + i * 0.002, 3)).filter((wet) => wet > 0).length
  assert.ok(column(0.055) > column(-0.055) + 3)
  assert.equal(pressure(PRINT_WIDE / 2, PRINT_TALL / 2, 3), 0)
})

test('the picture goes black before the lens passes through the mouth', () => {
  let last = Infinity
  for (let clock = 0; clock <= BLACKOUT_AT; clock += 1 / 120) {
    const gap = gapToLens(clock)
    assert.ok(gap > MOUTH_DEPTH && gap <= last)
    last = gap
  }
  assert.ok(last < MOUTH_DEPTH + 0.03)
})
