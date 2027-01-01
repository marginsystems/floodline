import assert from 'node:assert/strict'
import test from 'node:test'
import { pilot } from '../src/sim/pilot.ts'
import { arrival, createRoute, evenGaits, FIRST_FLOOR, GROUND_FLOOR, isMonster, SILL_Z } from '../src/sim/route.ts'
import type { Gaits, SimEvent, World } from '../src/sim/types.ts'
import { createWorld, retry, score, step } from '../src/sim/world.ts'

const careful = (world: World): boolean => pilot(world, 1)

function play(world: World, choose: (world: World) => boolean, limit = 60 * 900): SimEvent[] {
  const events = step(world, true)
  for (let i = 0; i < limit && world.phase !== 'dead' && world.phase !== 'escaped'; i++)
    events.push(...step(world, choose(world)))
  return events
}

function uneven(): Gaits {
  const base = evenGaits()
  const slow = { walk: { speed: 0.9, cycle: 1 }, run: { speed: 2.6, cycle: 2 }, creep: { speed: 1, cycle: 1.4 } }
  const fast = { walk: { speed: 1.9, cycle: 1.7 }, run: { speed: 3.8, cycle: 2.6 }, creep: { speed: 1.8, cycle: 2 } }
  return { ...base, elder: slow, worker: slow, courier: fast, nurse: fast }
}

test('the same seed and the same presses give the same run', () => {
  const runs = [createWorld(7), createWorld(7)]
  for (const world of runs) play(world, careful, 3000)
  assert.ok(runs[0].saved.length > 0)
  assert.deepEqual(runs[0], runs[1])
})

test('the elevator goes down exactly one floor at a time to the ground', () => {
  const world = createWorld(3)
  const floors = play(world, careful).flatMap((event) => (event.type === 'arrive' ? [event.stop.floor] : []))
  assert.equal(floors[0], FIRST_FLOOR)
  floors.forEach((floor, i) => assert.equal(floor, FIRST_FLOOR - i))
  assert.equal(floors[floors.length - 1], GROUND_FLOOR + 1)
  assert.equal(world.floor, GROUND_FLOOR)
})

test('every route can be won with everyone aboard, whatever the gaits', () => {
  for (const gaits of [evenGaits(), uneven()])
    for (let seed = 1; seed <= 15; seed++) {
      const world = createWorld(seed, gaits)
      play(world, careful)
      assert.equal(world.phase, 'escaped', `seed ${seed} ended ${world.phase} at stop ${world.index}`)
      assert.equal(world.saved.length, world.total)
    }
})

test('every mimic shows itself more than a second before the doors', () => {
  for (const stop of createRoute(3, uneven()))
    for (const plan of stop.visitors)
      if (isMonster(plan)) assert.ok((SILL_Z - plan.revealAt) / plan.speed > 1.1, `${plan.tell} is too quick`)
})

test('whoever follows arrives after the one in front', () => {
  for (let seed = 1; seed <= 20; seed++)
    for (const { visitors } of createRoute(seed, uneven()))
      if (visitors.length === 2) assert.ok(arrival(visitors[1]) - arrival(visitors[0]) > 1)
})

test('never closing lets a monster in', () => {
  const world = createWorld(5)
  play(world, () => false)
  assert.equal(world.phase, 'dead')
  assert.ok(world.killer && isMonster(world.killer))
})

test('always closing leaves everyone behind', () => {
  const world = createWorld(5)
  play(world, (now) => now.phase === 'open')
  assert.equal(world.phase, 'escaped')
  assert.equal(world.saved.length, 0)
  assert.equal(world.lost.length, world.total)
})

test('someone shut out near the doors walks up and knocks', () => {
  const world = createWorld(5)
  const events = play(world, (now) => now.phase === 'open' && (now.visitors[0]?.z ?? -9) > -2.5, 1500)
  assert.ok(events.some((event) => event.type === 'knock'))
})

test('saved residents walk out on the ground floor before the tally', () => {
  const world = createWorld(2)
  step(world, true)
  while (world.phase !== 'exiting') step(world, careful(world))
  assert.ok(world.visitors.length > 0)
  assert.ok(world.visitors.every((visitor) => world.saved.some((rescue) => rescue.cast === visitor.cast)))
  for (let i = 0; i < 240; i++) step(world, false)
  assert.equal(world.phase, 'exiting')
  assert.ok(world.visitors[0].z < 0)
  while (world.phase === 'exiting') step(world, false)
  assert.equal(world.phase, 'escaped')
})

test('a retry replays the same floor and keeps earlier survivors', () => {
  const world = createWorld(9)
  play(world, () => false)
  const { index } = world
  const kept = world.saved.length
  retry(world)
  play(world, careful)
  assert.ok(index > 0)
  assert.ok(kept > 0)
  assert.equal(world.phase, 'escaped')
  assert.equal(world.saved.length, world.total)
})

test('a full rescue scores the most and retries cost points', () => {
  const clean = createWorld(4)
  assert.equal(score(clean), 0)
  play(clean, careful)
  assert.equal(score(clean), clean.total * 100 + clean.barred * 50 + 1000)
  const empty = createWorld(4)
  play(empty, (now) => now.phase === 'open')
  assert.ok(score(empty) < score(clean))
  const again = createWorld(4)
  play(again, () => false)
  retry(again)
  play(again, careful)
  assert.equal(score(again), score(clean) - 300)
})

test('skipping the walk out leaves nobody coming back in', () => {
  const world = createWorld(2)
  step(world, true)
  while (world.phase !== 'exiting') step(world, careful(world))
  for (let i = 0; i < 100; i++) step(world, false)
  step(world, true)
  assert.equal(world.phase, 'escaped')
  for (let i = 0; i < 600; i++) step(world, false)
  assert.ok(world.visitors.every((visitor) => visitor.state === 'leaving' || visitor.state === 'gone'))
})
