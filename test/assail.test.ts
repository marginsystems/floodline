import assert from 'node:assert/strict'
import test from 'node:test'
import { seek } from '../src/debug.ts'
import { HOPS, LANDED, leap, PRY, pryGap, prySince, straining } from '../src/sim/assail.ts'
import { travelShare } from '../src/sim/descent.ts'
import { createRoute, evenGaits, isMonster } from '../src/sim/route.ts'
import type { SimEvent, Visitor, World } from '../src/sim/types.ts'
import { createWorld, HALT_Z, HELD_TIME, retry, STEP, step } from '../src/sim/world.ts'
import { entering, entranceOf, SEEN_AT } from '../src/view/assault.ts'
import { HALL, levelsAt } from '../src/view/levels.ts'
import { gapHalf, grasping, gripOnLeaf, lunging, through } from '../src/view/pry.ts'

const open = (d: number): number => d * d * (3 - 2 * d)
const named = (events: readonly SimEvent[], type: SimEvent['type']): SimEvent[] => events.filter((e) => e.type === type)

function meet(seed: number, index: number, wait: number): [World, Visitor] {
  const world = createWorld(seed)
  seek(world, index)
  while (world.phase !== 'open') step(world, false)
  for (let i = 0; i < wait * 60; i++) step(world, false)
  const monster = world.visitors.find(isMonster)
  assert.ok(monster && world.phase === 'open')
  return [world, monster]
}

const floors = (seed: number): number[] =>
  createWorld(seed).stops.flatMap((stop, i) => (stop.visitors.some(isMonster) ? [i] : []))

test('a monster is at the doors a fifth of a second after the press, from any distance', () => {
  for (let seed = 1; seed <= 12; seed++)
    for (const index of floors(seed)) {
      const [world, monster] = meet(seed, index, 0.3)
      const far = monster.z
      assert.ok(far < -4, `${far}`)
      const events = step(world, true)
      assert.equal(named(events, 'snap').length, 1)
      assert.equal(monster.state, 'barred')
      for (let i = 0; i < Math.ceil(LANDED * 60) + 1; i++) step(world, false)
      assert.ok(Math.abs(monster.z - HALT_Z) < 1e-9)
      assert.equal(monster.shown, 1)
      assert.ok(world.door > 0.3, `the doors are ${world.door} open when it lands`)
    }
})

test('it never gets in: the press decides, and the doors shut in its face', () => {
  for (let seed = 1; seed <= 12; seed++)
    for (const index of floors(seed)) {
      const [world, monster] = meet(seed, index, 0.5)
      const saved = world.saved.length
      const events = step(world, true)
      while (!named(events, 'leave').length) events.push(...step(world, false))
      assert.equal(named(events, 'caught').length, 0)
      assert.equal(named(events, 'pound').length, 1)
      assert.equal(world.saved.length, saved)
      assert.ok(monster.z < HALT_Z + 1e-9)
      const at = events.findIndex((e) => e.type === 'pound')
      assert.ok(at >= 0 && at < events.findIndex((e) => e.type === 'shut'))
    }
})

test('the way to the doors is made of hops, not of steps', () => {
  const places = new Set<number>()
  const [world, monster] = meet(3, 1, 0.3)
  step(world, true)
  for (let i = 0; i < HELD_TIME * 60; i++) {
    places.add(monster.z)
    assert.equal(monster.z, monster.lastZ)
    step(world, false)
  }
  assert.equal(places.size, HOPS.length + 1)
  assert.equal(leap(0), 0)
  assert.equal(leap(LANDED), 1)
})

test('it takes the free window when someone already stands at the other one', () => {
  for (let seed = 1; seed <= 40; seed++)
    for (const index of floors(seed)) {
      const [world] = meet(seed, index, 0.3)
      step(world, true)
      const at = (wanted: boolean): number[] =>
        world.visitors
          .filter((v) => v.state === 'barred' && isMonster(v) === wanted && (wanted || v.z > -3))
          .map((v) => (v.lane < 0 ? -1 : 1))
      const people = new Set(at(false))
      if (people.size === 1) assert.ok(!people.has(at(true)[0]))
    }
})

test('the doors are pried open about once in ten floors, never on the first monster or beside the halt', () => {
  let count = 0
  const rides = 400
  const places = new Set<number>()
  for (let seed = 0; seed < rides; seed++) {
    const { stops, pries, snag } = createWorld(seed)
    assert.ok(pries.length >= 1 && pries.length <= 2)
    assert.deepEqual(stops, createRoute(seed, evenGaits()))
    if (pries.length === 2) assert.ok(pries[1] - pries[0] >= 3)
    for (const index of pries) {
      assert.ok(stops[index].visitors.some(isMonster))
      assert.ok(index > 2 && index !== snag && index !== snag - 1)
      places.add(index)
    }
    count += pries.length
  }
  const share = count / (rides * 14)
  assert.ok(share > 0.085 && share < 0.115, `${share}`)
  assert.ok(places.size >= 9)
})

test('it forces the doors open jerk by jerk, then the elevator drops and they slam shut', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const { pries } = createWorld(seed)
    const [world, monster] = meet(seed, pries[0], 0.4)
    const events = step(world, true)
    while (prySince(monster) < 0) events.push(...step(world, false))
    assert.ok(straining(world.visitors) >= 0)
    let widest = 0
    while (world.phase === 'shut') {
      events.push(...step(world, false))
      widest = Math.max(widest, gapHalf(open(world.door)))
    }
    assert.ok(widest > 0.19 && widest < 0.25, `${widest}`)
    assert.equal(world.phase, 'travel')
    assert.ok(world.door > 0.2)
    while (!named(events, 'slam').length) events.push(...step(world, false))
    assert.equal(world.door, 0)
    const { above } = levelsAt(travelShare(world), HALL.pitch)
    assert.ok(above > 0.15 && above < 0.6, `the floor is ${above} m higher`)
    assert.equal(named(events, 'pry').length, 1)
    assert.equal(named(events, 'heave').length, 4)
    assert.equal(named(events, 'caught').length, 0)
    while (world.phase === 'travel') {
      step(world, false)
      if (world.phase === 'travel') assert.equal(world.door, 0)
      if (world.clock > 1) assert.equal(straining(world.visitors), -1)
      if (world.phase === 'travel') assert.ok(prySince(monster) > 0, 'it lets go behind the doors')
    }
    assert.equal(world.phase, 'opening')
  }
})

test('the doors move in jerks and never jump', () => {
  for (let t = 0; t < PRY.slam + 0.2; t += STEP) {
    assert.ok(Math.abs(pryGap(t + STEP) - pryGap(t)) < 0.06, `${t}`)
    assert.ok(pryGap(t) >= 0 && pryGap(t) < 0.45)
  }
  assert.equal(pryGap(0), 0)
  assert.equal(pryGap(PRY.slam), 0)
})

test('head and arms only come through a gap that is wide enough', () => {
  assert.equal(through(0.04), 0)
  assert.equal(through(0.16), 1)
  assert.equal(lunging(LANDED + 0.1, 0.05), 0)
  assert.equal(lunging(0, 0.5), 0)
  assert.equal(grasping(PRY.slip), 0)
  for (let t = 0; t < PRY.slam; t += STEP) {
    const half = gapHalf(open(pryGap(t)))
    if (grasping(t) > 0.5) assert.ok(half > 0.1, `${t}: ${half}`)
    for (const left of [true, false]) {
      const { place } = gripOnLeaf(left, half, 1.5, t)
      assert.ok(Math.abs(place.x) <= Math.max(0.012, half))
      assert.ok(place.z < 0)
    }
  }
})

test('the scare comes from four sides and always ends in front of the lens', () => {
  const seen = new Set<string>()
  for (let retries = 0; retries < 4; retries++) {
    const entrance = entranceOf(11, retries)
    seen.add(entrance)
    const late = entering(entrance, 0.6)
    assert.deepEqual([Math.abs(late.x), Math.abs(late.y), Math.abs(late.roll)], [0, 0, 0])
    const there = entering(entrance, SEEN_AT + 0.11)
    assert.ok(Math.hypot(there.x, there.y) < 1e-6)
  }
  assert.equal(seen.size, 4)
})

test('two deaths in a row never look the same, whatever the seed', () => {
  for (const seed of [-7, -1, 0, 1, 2 ** 32 - 1])
    for (let retries = 0; retries < 8; retries++)
      assert.notEqual(entranceOf(seed, retries), entranceOf(seed, retries + 1))
})

test('dying twice on one floor never looks the same', () => {
  const world = createWorld(5)
  const index = floors(5)[1]
  seek(world, index)
  const seen: string[] = []
  for (let death = 0; death < 3; death++) {
    while (world.phase !== 'dead') step(world, false)
    assert.equal(world.index, index)
    seen.push(entranceOf(world.seed, world.retries))
    retry(world)
  }
  assert.equal(new Set(seen).size, 3)
})
