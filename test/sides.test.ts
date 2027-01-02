import assert from 'node:assert/strict'
import test from 'node:test'
import { arrange, seek } from '../src/debug.ts'
import people from '../src/generated/people.json' with { type: 'json' }
import { ajar, leafAt } from '../src/view/rooms.ts'
import { createRoute, DARK_Z, evenGaits, isMonster, LUNGE_AT, PEOPLE, SILL_Z } from '../src/sim/route.ts'
import { DOOR_LEAD, DOOR_Z, inSight, shareWalked, sideDoor, spotAt, throughDoor, wayOut } from '../src/sim/sides.ts'
import type { Gaits, Plan, SimEvent, Stop, World } from '../src/sim/types.ts'
import { createWorld, step } from '../src/sim/world.ts'

const PLAN: Plan = {
  cast: 'clerk',
  tell: 'none',
  delay: 0.3,
  speed: 1.1,
  start: -8.6,
  lane: 0.3,
  revealAt: 0,
  running: false,
  pauseAt: 0,
  pause: 0,
  side: 0,
}

const gaits: Gaits = { ...evenGaits(), elder: { ...evenGaits().elder, walk: { speed: 0.9, cycle: 1 } } }
const measured = { ...gaits }
for (const cast of [...PEOPLE, 'stalker'] as const) {
  const { walk, run } = people[cast].clips
  const even = gaits[cast]
  measured[cast] = { ...even, walk: { ...even.walk, speed: walk.speed }, run: { ...even.run, speed: run.speed } }
}
const ride = (pace: Gaits): Stop[][] => Array.from({ length: 120 }, (_, i) => createRoute(i + 1, pace))
const routes = ride(gaits)
const every = [...routes, ...ride(measured)].flat()

test('some visitors come through a side door, most come out of the dark', () => {
  const walkers = routes.flat().flatMap((stop) => stop.visitors.filter((plan) => !plan.running))
  const share = walkers.filter((plan) => plan.side !== 0).length / walkers.length
  assert.ok(share > 0.05 && share < 0.3, `${share}`)
  for (const side of [-1, 1]) assert.ok(walkers.some((plan) => plan.side === side))
})

test('everybody else starts behind the last light', () => {
  for (const stop of every)
    for (const plan of stop.visitors)
      if (plan.side === 0) assert.ok(plan.start <= DARK_Z, `${plan.cast} at ${plan.start}`)
})

test('no door opens on the floors that teach, on wet floors or for a hunt', () => {
  for (const stop of routes.flat())
    if (stop.hint || stop.puddle || stop.mood === 'alarm' || stop.mood === 'blackout')
      assert.ok(stop.visitors.every((plan) => plan.side === 0))
})

test('a door says nothing about who comes out of it', () => {
  for (let seed = 1; seed <= 60; seed++)
    for (let index = 3; index < 12; index++) {
      const human = sideDoor(PLAN, seed, index, LUNGE_AT)
      const mimic = sideDoor({ ...PLAN, tell: 'neck', revealAt: LUNGE_AT }, seed, index, LUNGE_AT)
      assert.deepEqual([human.side, human.start, human.delay], [mimic.side, mimic.start, mimic.delay])
    }
})

test('whoever uses a door is in sight for more than four seconds', () => {
  for (const stop of every)
    for (const plan of stop.visitors) if (plan.side !== 0) assert.ok(inSight(plan, LUNGE_AT) > 4)
})

test('nobody walks more than a quarter slower or faster than the recorded clip', () => {
  for (const pace of [gaits, measured])
    for (const plan of ride(pace).flatMap((route) => route.flatMap((stop) => stop.visitors))) {
      if (plan.running) continue
      const share = plan.speed / pace[plan.cast].walk.speed
      assert.ok(share > 0.75 && share < 1.25, `${plan.cast} ${share}`)
    }
})

test('the share of a walk counts the way out of the room', () => {
  for (const side of [-1, 1] as const) {
    const world = staged(side)
    let last = 0
    for (let i = 0; i < 60 * 25 && world.visitors[0]?.state !== 'boarding'; i++) {
      step(world, false)
      const visitor = world.visitors[0]
      if (visitor?.state !== 'walking') continue
      const share = shareWalked(visitor, SILL_Z)
      assert.ok(share >= last && share - last < 0.01, `${share} after ${last}`)
      last = share
    }
    assert.ok(last > 0.98 && last < 1.02, `${last}`)
  }
})

test('the way out of a room is one smooth curve into the walking lane', () => {
  for (const side of [-1, 1] as const)
    for (const lane of [-0.3, 0, 0.3]) {
      const plan = throughDoor({ ...PLAN, lane }, side)
      const way = wayOut(plan)
      let last = spotAt(plan, 0)
      assert.ok(Math.abs(last.x) > 2 && Math.abs(last.z - DOOR_Z[side]) < 0.2)
      for (let s = 0.02; s <= way; s += 0.02) {
        const spot = spotAt(plan, s)
        assert.ok(Math.abs(Math.hypot(spot.x - last.x, spot.z - last.z) - 0.02) < 1e-3)
        if (Math.abs(spot.x) > 1.2) assert.ok(Math.abs(spot.z - plan.start) < 0.1, 'it walks through the frame')
        last = spot
      }
      const end = spotAt(plan, way)
      assert.ok(Math.abs(end.x - lane) < 1e-6)
    }
})

function staged(side: -1 | 1): World {
  const world = createWorld(5)
  arrange(world, { tell: 'none', z: 0, stop: 6, side, lane: 0.2 })
  return world
}

test('the door creaks before anybody steps out, and the body faces the way it walks', () => {
  for (const side of [-1, 1] as const) {
    const world = staged(side)
    const events: SimEvent[] = []
    for (let i = 0; i < 60 * 25 && !events.some((event) => event.type === 'board'); i++) {
      const before = world.visitors[0]
      const from = before ? { x: before.x, z: before.z } : null
      events.push(...step(world, false))
      const v = world.visitors[0]
      if (!v || !from || v.state !== 'walking') continue
      const moved = Math.hypot(v.x - from.x, v.z - from.z)
      if (moved < 0.005) continue
      const off = Math.atan2(v.x - from.x, v.z - from.z) - v.yaw
      assert.ok(Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.2, `${off} at ${v.x}, ${v.z}`)
    }
    const order = events.map((event) => event.type)
    assert.ok(order.includes('creak') && order.indexOf('creak') < order.indexOf('appear'))
    assert.equal(order.filter((type) => type === 'creak').length, 1)
    assert.ok(order.includes('board'))
  }
})

test('a monster still in its room comes out through the doorway, shut out or called in', () => {
  for (const button of ['right', 'left'] as const) {
    const world = createWorld(5)
    arrange(world, { tell: 'neck', z: 0, stop: 6, side: -1 })
    for (let i = 0; i < 60 * 9 && world.phase !== 'open'; i++) step(world, false)
    const inside = world.visitors.find(isMonster)
    assert.ok(inside && Math.abs(inside.x) > 1.39, 'it is still in its room')
    const door = inside.z
    inside.age = -DOOR_LEAD - 0.3
    const events = step(world, true, button)
    const mimic = world.visitors.find(isMonster)
    assert.ok(mimic && mimic.age >= 0, 'its door is open')
    assert.equal(mimic.called, button === 'left')
    assert.ok(Math.abs(Math.abs(mimic.x) - 1) < 0.1 && Math.abs(mimic.z - door) < 0.2, 'it starts in the doorway')
    for (let i = 0; i < 60 && mimic.z < -1; i++) {
      const last: number = mimic.z
      events.push(...step(world, false))
      assert.ok(Math.abs(mimic.x) <= 1 && mimic.z >= last, `${mimic.x}, ${mimic.z}`)
    }
    assert.equal(events.filter((event) => event.type === 'creak').length, 1)
    assert.ok(mimic.z >= -1, 'it reaches the elevator')
  }
})

test('a visitor staged behind a door can hesitate on the way', () => {
  const world = createWorld(5)
  arrange(world, { tell: 'none', z: 0, stop: 6, side: -1, pause: 1 })
  let still = 0
  for (let i = 0; i < 60 * 25 && world.visitors[0]?.state !== 'boarding'; i++) {
    step(world, false)
    const visitor = world.visitors[0]
    if (visitor?.state === 'walking' && visitor.age > 1 && visitor.velocity === 0) still++
  }
  assert.equal(world.visitors[0]?.state, 'boarding')
  assert.ok(still > 30, `${still}`)
})

test('a door opens a crack, waits and then swings wide before the visitor is through', () => {
  assert.equal(ajar(-DOOR_LEAD - 1), 0)
  assert.ok(ajar(-DOOR_LEAD + 0.4) > 0.05 && ajar(-DOOR_LEAD + 0.4) < 0.2)
  assert.ok(ajar(0.6) > 0.99)
})

test('only what lies inside a door frame swings with the door', () => {
  const near = { x: -1.49, y: 1, z: -5 }
  assert.equal(leafAt([near, { ...near, z: -5.4 }, { ...near, y: 2 }]), 'left')
  assert.equal(leafAt([near, { ...near, z: -4.2 }]), null)
  assert.equal(leafAt([{ x: 1.49, y: 1, z: -7.2 }]), 'right')
  assert.equal(leafAt([{ x: -1.49, y: 1, z: -7.5 }]), null)
})

test('a floor reached twice has its visitors back in their rooms', () => {
  const world = staged(-1)
  for (let i = 0; i < 60 * 8; i++) step(world, false)
  seek(world, 6)
  assert.ok(world.coming.every((v) => v.walked === 0 && v.state === 'waiting' && Math.abs(v.x) > 2))
})
