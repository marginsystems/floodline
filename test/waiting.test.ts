import assert from 'node:assert/strict'
import test from 'node:test'
import { seek } from '../src/debug.ts'
import { arrival, createRoute, evenGaits, isMonster, START_TIME } from '../src/sim/route.ts'
import type { World } from '../src/sim/types.ts'
import { createWorld, retry, STEP, step } from '../src/sim/world.ts'

function until(world: World, done: (world: World) => boolean): void {
  for (let i = 0; i < 60 * 60 && !done(world); i++) step(world, false)
  assert.ok(done(world), `stuck in ${world.phase}`)
}

function floorWith(people: number): World {
  const world = createWorld(5)
  const index = world.stops.findIndex(({ visitors }) => visitors.length === people && !visitors.some(isMonster))
  assert.ok(index >= 0)
  seek(world, index)
  return world
}

test('the next visitors stand on their floor during the whole ride and nobody is swapped on arrival', () => {
  const world = createWorld(5)
  step(world, true)
  const waiting = [...world.coming]
  assert.equal(waiting.length, world.stops[0].visitors.length)
  const places = waiting.map((v) => [v.x, v.z, v.yaw, v.age])
  while (world.phase === 'travel') {
    assert.deepEqual(world.coming, waiting)
    step(world, false)
  }
  assert.equal(world.visitors.length, waiting.length)
  world.visitors.forEach((v, i) => assert.equal(v, waiting[i]))
  assert.deepEqual(
    waiting.map((v) => [v.x, v.z, v.yaw, v.age]),
    places,
  )
  assert.deepEqual(world.coming, [])
})

test('a retry finds the same floor waiting again', () => {
  const world = createWorld(5)
  step(world, true)
  until(world, (now) => now.phase === 'dead')
  retry(world)
  const plans = world.stops[world.index].visitors
  assert.deepEqual(
    world.coming.map((v) => [v.cast, v.z, v.state]),
    plans.map((plan) => [plan.cast, plan.start, 'waiting']),
  )
})

test('people who wait together leave room between them and set off from front to back', () => {
  for (let seed = 1; seed <= 40; seed++)
    for (const { visitors } of createRoute(seed, evenGaits()))
      if (visitors.every((plan) => plan.tell !== 'stalker'))
        visitors.slice(1).forEach((plan, i) => {
          assert.ok(visitors[i].start - plan.start > 0.89, `${visitors[i].start} and ${plan.start}`)
          assert.ok(plan.start >= -13.5)
          assert.ok(plan.delay - visitors[i].delay > 0.49)
        })
})

test('everyone starts from a standstill and gains speed evenly', () => {
  const world = floorWith(3)
  until(world, (now) => now.phase === 'opening')
  assert.ok(world.visitors.every((v) => v.velocity === 0))
  const ticks = world.visitors.map(() => 0)
  while (world.visitors.some((v) => v.velocity < v.speed)) {
    const before = world.visitors.map((v) => v.velocity)
    step(world, false)
    world.visitors.forEach((v, i) => {
      assert.ok(v.velocity - before[i] < v.speed * 0.03)
      if (v.velocity > before[i]) ticks[i]++
    })
    assert.ok(world.visitors[0].z < -3, 'everyone is under way before the first one arrives')
  }
  for (const count of ticks) assert.ok(Math.abs(count * STEP - START_TIME) < 0.05, `${count} steps`)
})

test('everyone in a group boards when the plan says so', () => {
  const world = floorWith(3)
  const plans = world.stops[world.index].visitors
  until(world, (now) => now.phase === 'opening')
  const began = world.tick
  world.visitors.forEach((visitor, i) => {
    until(world, () => visitor.state === 'boarding')
    const seconds = (world.tick - began) * STEP
    assert.ok(Math.abs(seconds - arrival(plans[i])) < 0.2, `${seconds} s, not ${arrival(plans[i])} s`)
  })
})

test('whoever had not set off when the doors closed stays there during the next ride', () => {
  const world = floorWith(3)
  until(world, (now) => now.phase === 'opening' && now.visitors[0].state === 'walking')
  const late = world.visitors.filter((v) => v.state === 'waiting')
  assert.ok(late.length > 0)
  const places = late.map((v) => [v.x, v.z, v.age])
  step(world, true)
  until(world, (now) => now.phase === 'travel')
  assert.ok(world.coming.every((v) => !late.includes(v)))
  while (world.phase === 'travel') {
    assert.ok(late.every((v) => v.state === 'unseen' && world.visitors.includes(v)))
    step(world, false)
  }
  assert.deepEqual(
    late.map((v) => [v.x, v.z, v.age]),
    places,
  )
  assert.ok(world.visitors.every((v) => !late.includes(v)))
})

test('doors that close on someone who just set off do not jolt them forward', () => {
  const world = floorWith(1)
  until(world, (now) => now.phase === 'opening')
  const [visitor] = world.visitors
  until(world, () => visitor.velocity > 0)
  let last = visitor.velocity
  step(world, true)
  for (let i = 0; i < 60; i++) {
    step(world, false)
    assert.ok(visitor.velocity - last < 0.1, `${last} to ${visitor.velocity}`)
    last = visitor.velocity
  }
})
