import assert from 'node:assert/strict'
import test from 'node:test'
import { pilot } from '../src/sim/pilot.ts'
import { rank, score, streakBonus } from '../src/sim/score.ts'
import type { World } from '../src/sim/types.ts'
import { createWorld, retry, step } from '../src/sim/world.ts'

function run(world: World, done: (world: World) => boolean, choose = (now: World): boolean => pilot(now, 1)): number {
  let earned = 0
  for (let i = 0; i < 60 * 600 && !done(world); i++)
    for (const event of step(world, choose(world))) if (event.type === 'shut') earned += event.bonus
  assert.ok(done(world))
  return earned
}

test('the streak bonus grows from the second floor in a row up to a limit', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 12].map(streakBonus), [0, 0, 10, 20, 30, 40, 40])
})

test('right calls in a row earn a bonus and a wrong one ends the streak', () => {
  const world = createWorld(8)
  const earned = run(world, (now) => now.index === 2 && now.phase === 'open')
  assert.equal(world.streak, 2)
  assert.equal(earned, 10)
  assert.equal(score(world), 160)
  step(world, true)
  assert.equal(world.streak, 0)
  assert.equal(world.best, 2)
  assert.equal(world.bonus, 10)
})

test('a full ride pays the bonus it announced', () => {
  const world = createWorld(8)
  const earned = run(world, (now) => now.phase === 'escaped')
  assert.equal(world.best, world.stops.filter((stop) => stop.visitors.length).length)
  assert.equal(earned, world.bonus)
})

test('a retry ends the streak and keeps the bonus earned before', () => {
  const world = createWorld(8)
  run(world, (now) => now.index === 3)
  run(
    world,
    (now) => now.phase === 'dead',
    () => false,
  )
  retry(world)
  assert.equal(world.streak, 0)
  assert.equal(world.best, 3)
  assert.equal(world.bonus, 30)
})

test('the rank follows rescues and retries', () => {
  const world = createWorld(8)
  assert.equal(rank(world).grade, 'E')
  run(world, (now) => now.phase === 'escaped')
  assert.equal(rank(world).grade, 'S')
  world.retries = 1
  assert.equal(rank(world).grade, 'A')
  world.retries = 0
  const grades = [0.75, 0.5, 0.15].map(
    (share) => rank({ ...world, saved: world.saved.slice(0, Math.round(share * world.savable)) }).grade,
  )
  assert.deepEqual(grades, ['B', 'C', 'D'])
})
