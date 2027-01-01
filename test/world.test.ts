import assert from 'node:assert/strict'
import test from 'node:test'
import { createRoute, isMonster } from '../src/sim/route.ts'
import type { SimEvent, World } from '../src/sim/types.ts'
import { createWorld, retry, score, SILL_Z, step } from '../src/sim/world.ts'

function careful(world: World): boolean {
  const coming = world.visitors.filter((visitor) => visitor.state === 'walking' || visitor.state === 'waiting')
  coming.sort((a, b) => (SILL_Z - a.z) / a.speed - (SILL_Z - b.z) / b.speed)
  const first = coming[0]
  return world.phase === 'open' && first !== undefined && isMonster(first) && first.shown > 0.5
}

function play(world: World, choose: (world: World) => boolean, limit = 60 * 600): SimEvent[] {
  const events = step(world, true)
  for (let i = 0; i < limit && world.phase !== 'dead' && world.phase !== 'escaped'; i++)
    events.push(...step(world, choose(world)))
  return events
}

test('the same seed and the same presses give the same run', () => {
  const runs = [createWorld(7), createWorld(7)]
  for (const world of runs) play(world, careful, 3000)
  assert.ok(runs[0].saved.length > 0)
  assert.deepEqual(runs[0], runs[1])
})

test('every route descends and can be won with everyone aboard', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const route = createRoute(seed)
    route.forEach((stop, i) => assert.ok(i === 0 || stop.floor < route[i - 1].floor))
    const world = createWorld(seed)
    play(world, careful)
    assert.equal(world.phase, 'escaped', `seed ${seed} ended ${world.phase} at stop ${world.index}`)
    assert.equal(world.saved.length, world.total)
  }
})

test('every mimic shows itself at least a second before the doors', () => {
  for (const stop of createRoute(3))
    for (const plan of stop.visitors)
      if (isMonster(plan)) assert.ok((SILL_Z - plan.revealAt) / plan.speed > 1.1, `${plan.tell} is too quick`)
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
