import assert from 'node:assert/strict'
import test from 'node:test'
import { EXIT_OPEN, glide, pace, TRAVEL_TIME, travelShare } from '../src/sim/descent.ts'
import { pilot } from '../src/sim/pilot.ts'
import { isMonster } from '../src/sim/route.ts'
import type { World } from '../src/sim/types.ts'
import { createWorld, retry, STEP, step } from '../src/sim/world.ts'
import {
  DOOR_HALF,
  DOOR_TOP,
  floorName,
  HALL,
  partOf,
  levelsAt,
  LOBBY,
  mirrorsAbove,
  PANE,
  roll,
  STEP_OUT,
} from '../src/view/levels.ts'

function until(world: World, done: (world: World) => boolean, choose = (now: World): boolean => pilot(now, 1)): void {
  for (let i = 0; i < 60 * 600 && !done(world); i++) step(world, choose(world))
  assert.ok(done(world), `stuck in ${world.phase}`)
}

test('the ride between floors starts and ends gently and never jumps', () => {
  assert.equal(glide(0), 0)
  assert.ok(Math.abs(glide(1) - 1) < 1e-9)
  assert.equal(pace(0), 0)
  assert.equal(pace(1), 0)
  assert.ok(TRAVEL_TIME >= 2, 'the ride is long enough to watch')
  const steps = Math.round(TRAVEL_TIME / STEP)
  for (let i = 1; i <= steps; i++) {
    const moved = (glide(i / steps) - glide((i - 1) / steps)) * HALL.pitch
    assert.ok(moved >= 0 && moved < 0.05, `moved ${moved} m in one step`)
  }
})

test('the floor left behind rises while the next one comes up from below', () => {
  for (const { pitch } of [HALL, LOBBY]) {
    assert.deepEqual(levelsAt(0, pitch), { above: 0, below: -pitch })
    const mid = levelsAt(0.5, pitch)
    assert.ok(mid.above > 0 && mid.below < 0)
    assert.ok(Math.abs(mid.above - mid.below - pitch) < 1e-9)
    assert.ok(Math.abs(levelsAt(1, pitch).below) < 1e-9)
  }
  assert.ok(mirrorsAbove(0, 1.32))
  assert.ok(!mirrorsAbove(1.3, 1.32))
})

test('the door windows show both floors at once halfway down', () => {
  const tall = PANE.y1 - PANE.y0
  for (const { pitch, open } of [HALL, LOBBY]) assert.ok(tall > (pitch - open) * 1.8)
  assert.ok(PANE.x1 < DOOR_HALF && PANE.y1 < DOOR_TOP)
  assert.ok(((PANE.x1 - PANE.x0) * tall) / (DOOR_HALF * DOOR_TOP) > 0.4)
})

test('whoever was shut out stays on the floor above during the ride', () => {
  const world = createWorld(5)
  step(world, true)
  until(world, (now) => now.phase === 'open' && now.visitors.some((v) => isMonster(v) && v.z > -3))
  step(world, true)
  const left = world.visitors.filter((v) => v.state === 'barred')
  assert.ok(left.length > 0)
  until(world, (now) => now.phase === 'travel')
  assert.deepEqual(world.visitors, left)
  let last = world.floor
  const from = last
  while (world.phase === 'travel') {
    const events = step(world, false)
    assert.ok(!events.some((event) => event.type === 'pound' || event.type === 'knock'))
    assert.ok(world.floor <= last)
    last = world.floor
  }
  assert.equal(world.floor, from - 1)
  assert.ok(world.visitors.every((v) => !left.includes(v)))
})

test('only the first ride waits for the doors to close', () => {
  const world = createWorld(5)
  step(world, true)
  for (let i = 0; i < 20; i++) step(world, false)
  assert.equal(travelShare(world), 0)
  until(
    world,
    (now) => now.phase === 'dead',
    () => false,
  )
  retry(world)
  for (let i = 0; i < 20; i++) step(world, false)
  assert.ok(travelShare(world) > 0)
})

test('the floor number rolls from one floor to the next', () => {
  assert.deepEqual(roll(12), { from: 12, to: 11, share: 0 })
  assert.ok(Math.abs(roll(11.5).share - 0.5) < 1e-9)
  assert.equal(roll(11.2).share, 1)
  assert.equal(floorName(1), 'G')
  assert.equal(floorName(7), '7')
})

test('the cabin stays put and everything outside the doors moves', () => {
  assert.equal(partOf(0.06, 2.4, 0, 2.5), 'cabin')
  assert.equal(partOf(-0.065, 0.052, 2.3, 2.3), 'cabin')
  assert.equal(partOf(-0.15, -0.065, 0, 2.15), 'outside')
  assert.equal(partOf(-0.15, -0.065, 2.15, 2.15), 'plates')
  assert.equal(partOf(-0.065, -0.065, 0, 2.3), 'plates')
  assert.equal(partOf(-15.4, 2.5, 3.05, 3.05), 'shell')
  assert.equal(partOf(-0.15, -0.15, 0, 2.9), 'outside')
})

test('the camera steps into the lobby only after the doors are fully open', () => {
  const world = createWorld(2)
  step(world, true)
  until(world, (now) => now.phase === 'exiting')
  until(
    world,
    (now) => now.clock >= STEP_OUT,
    () => false,
  )
  assert.ok(STEP_OUT > EXIT_OPEN)
  assert.equal(world.door, 1)
})
