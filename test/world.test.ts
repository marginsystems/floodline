import assert from 'node:assert/strict'
import test from 'node:test'
import { pilot } from '../src/sim/pilot.ts'
import {
  arrival,
  createRoute,
  evenGaits,
  exposure,
  FIRST_FLOOR,
  GROUND_FLOOR,
  inWater,
  isMimic,
  isMonster,
  reachable,
  SILL_Z,
  STRANDED,
  TELLS,
} from '../src/sim/route.ts'
import type { Gaits, SimEvent, World } from '../src/sim/types.ts'
import { score } from '../src/sim/score.ts'
import { createWorld, hesitating, retry, step } from '../src/sim/world.ts'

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

test('every route can be won with everyone in reach aboard, whatever the gaits', () => {
  for (const gaits of [evenGaits(), uneven()])
    for (let seed = 1; seed <= 15; seed++) {
      const world = createWorld(seed, gaits)
      play(world, careful)
      assert.equal(world.phase, 'escaped', `seed ${seed} ended ${world.phase} at stop ${world.index}`)
      assert.equal(world.saved.length, world.savable)
      assert.ok(world.lost.every((rescue) => rescue.stranded))
    }
})

test('every mimic gives several seconds to spot its sign before it transforms', () => {
  for (const gaits of [evenGaits(), uneven()])
    for (let seed = 1; seed <= 10; seed++) {
      const stops = createRoute(seed, gaits)
      const mimics = stops.flatMap((stop) => stop.visitors).filter(isMimic)
      for (const tell of TELLS)
        assert.ok(
          mimics.some((plan) => plan.tell === tell),
          `${tell} is missing`,
        )
      for (const plan of mimics) assert.ok(exposure(plan) > 4, `${plan.cast} shows for ${exposure(plan)} s`)
      for (const { visitors } of stops) {
        const at = visitors.findIndex(isMimic)
        if (at > 0) assert.ok(visitors[at].delay + exposure(visitors[at]) - arrival(visitors[at - 1]) > 2)
      }
    }
})

test('a mimic walks like anyone else and is inside a split second after it transforms', () => {
  for (const gaits of [evenGaits(), uneven()]) {
    const world = createWorld(3, gaits)
    const mimics = world.stops.flatMap((stop, i) => (stop.visitors.some(isMimic) ? [i] : []))
    for (const index of mimics) {
      world.index = index
      world.phase = 'travel'
      world.clock = 0
      world.killer = null
      world.door = 0
      until(
        world,
        (now) => now.phase === 'open',
        () => false,
      )
      const mimic = world.visitors.find(isMimic)
      assert.ok(mimic)
      until(
        world,
        () => {
          if (mimic.shown === 0) assert.equal(mimic.gait, 'walk')
          return mimic.shown > 0
        },
        () => false,
      )
      assert.ok(SILL_Z - mimic.z < 1.5)
      const began = world.tick
      until(
        world,
        (now) => now.phase === 'caught',
        () => false,
      )
      const seconds = (world.tick - began) / 60
      assert.ok(seconds > 0.15 && seconds < 0.4, `${mimic.tell} took ${seconds} s`)
    }
  }
})

test('the automatic player shuts mimics out before they transform', () => {
  const world = createWorld(12, uneven())
  const events = play(world, careful)
  assert.equal(world.phase, 'escaped')
  assert.ok(!events.some((event) => event.type === 'reveal' && isMimic(event.visitor)))
})

test('only some floors have a puddle, and few mimics hide in one', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const stops = createRoute(seed, uneven())
    const wet = stops.filter((stop) => stop.puddle)
    const hidden = stops.filter((stop) => stop.visitors.some((plan) => inWater(plan.tell)))
    assert.ok(wet.length >= 3 && wet.length <= stops.length / 2, `${wet.length} wet floors`)
    assert.ok(hidden.length >= 1 && hidden.length <= 2)
    assert.ok(hidden.every((stop) => stop.puddle))
    assert.ok(wet.length > hidden.length)
    assert.ok(wet.some((stop) => !stop.visitors.some(isMonster)))
  }
})

test('each floor sends one to three visitors, and a mimic can stand anywhere among them', () => {
  const sizes = new Set<number>()
  const places = new Set<string>()
  for (let seed = 1; seed <= 40; seed++) {
    let stranded = 0
    for (const { visitors } of createRoute(seed, uneven())) {
      if (visitors.some((plan) => plan.tell === 'stalker')) {
        assert.ok(visitors.slice(reachable(visitors).length).every(isMonster))
        continue
      }
      sizes.add(visitors.length)
      assert.ok(visitors.length >= 1 && visitors.length <= 3)
      assert.equal(new Set(visitors.map((plan) => plan.cast)).size, visitors.length)
      visitors.slice(0, -1).forEach((plan) => assert.equal(plan.pause, 0))
      const at = visitors.findIndex(isMimic)
      assert.ok(visitors.filter(isMimic).length <= 1)
      if (at >= 0 && visitors.length > 1) {
        places.add(`${at}/${visitors.length}`)
        stranded += visitors.length - 1 - at
      }
    }
    assert.equal(stranded, STRANDED)
  }
  assert.deepEqual([...sizes].sort(), [1, 2, 3])
  assert.deepEqual([...places].sort(), ['0/2', '0/3', '1/2', '1/3', '2/3'])
})

function trapped(world: World, ahead: number): void {
  const index = world.stops.findIndex(
    (stop) =>
      stop.visitors.some(isMimic) && stop.visitors.findIndex(isMimic) === ahead && ahead < stop.visitors.length - 1,
  )
  assert.ok(index >= 0)
  world.index = index
  world.phase = 'travel'
  world.clock = 0
  until(world, (now) => now.phase === 'open')
}

function seeded(ahead: number): World {
  for (let seed = 1; ; seed++) {
    const world = createWorld(seed)
    if (world.stops.some((s) => s.visitors.findIndex(isMimic) === ahead && ahead < s.visitors.length - 1)) return world
  }
}

test('residents behind a mimic cannot be saved, and that costs no streak', () => {
  const world = seeded(0)
  trapped(world, 0)
  const behind = world.visitors.length - 1
  const events = until(world, (now) => now.phase === 'shut')
  assert.deepEqual(events.at(-1), { type: 'shut', monsters: 1, people: 0, stranded: behind, bonus: 0 })
  assert.equal(world.saved.length, 0)
  assert.equal(world.lost.length, behind)
  assert.ok(world.lost.every((rescue) => rescue.stranded))
  assert.equal(world.streak, 1)
})

test('shutting out a resident ahead of a mimic is still a mistake', () => {
  const world = seeded(1)
  trapped(world, 1)
  world.streak = 3
  step(world, true)
  const events = until(world, (now) => now.phase === 'shut')
  assert.deepEqual(events.at(-1), { type: 'shut', monsters: 1, people: 1, stranded: 1, bonus: 0 })
  assert.equal(world.streak, 0)
})

test('whoever follows arrives after the one in front', () => {
  for (let seed = 1; seed <= 20; seed++)
    for (const { visitors } of createRoute(seed, uneven()))
      visitors.slice(1).forEach((plan, i) => assert.ok(arrival(plan) - arrival(visitors[i]) > 1))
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
  assert.equal(world.saved.length, world.savable)
})

test('a full rescue scores the most and retries cost points', () => {
  const clean = createWorld(4)
  assert.equal(score(clean), 0)
  play(clean, careful)
  assert.ok(clean.bonus > 0)
  assert.equal(score(clean), clean.savable * 100 + clean.barred * 50 + clean.bonus + 1000)
  const empty = createWorld(4)
  play(empty, (now) => now.phase === 'open')
  assert.ok(score(empty) < score(clean))
  const again = createWorld(4)
  play(again, () => false)
  retry(again)
  play(again, careful)
  assert.ok(again.bonus < clean.bonus)
  assert.equal(score(again), score(clean) - 300 - (clean.bonus - again.bonus))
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

function until(world: World, done: (world: World) => boolean, choose = careful): SimEvent[] {
  const events: SimEvent[] = []
  for (let i = 0; i < 60 * 600 && !done(world); i++) events.push(...step(world, choose(world)))
  assert.ok(done(world), `stuck in ${world.phase} at stop ${world.index}`)
  return events
}

test('every ride has 14 stops and ends with a chase', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const stops = createRoute(seed, uneven())
    assert.equal(stops.length, 14)
    const last = stops[stops.length - 1].visitors
    assert.equal(last.length, 2)
    assert.ok(last[0].running && !isMonster(last[0]))
    assert.equal(last[1].tell, 'stalker')
  }
})

test('residents and one mimic hesitate on every ride', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const plans = createRoute(seed, uneven()).flatMap((stop) => stop.visitors)
    const stalling = plans.filter((plan) => plan.pause > 0)
    assert.ok(stalling.some((plan) => !isMonster(plan)))
    const mimics = stalling.filter(isMonster)
    assert.equal(mimics.length, 1)
    for (const plan of stalling) assert.ok(plan.pauseAt > plan.start && plan.pauseAt < SILL_Z - 1)
    for (const plan of mimics) assert.ok(plan.pauseAt < plan.revealAt)
    assert.ok(createRoute(seed, uneven()).some((s) => s.visitors.length === 1 && s.visitors[0].tell === 'stalker'))
  }
})

test('a hesitating resident stands still and then walks on', () => {
  const world = createWorld(6)
  until(world, (now) => now.visitors.some((v) => hesitating(v) && !isMonster(v)))
  const visitor = world.visitors[world.visitors.length - 1]
  const at = visitor.z
  const began = world.tick
  until(world, () => !hesitating(visitor))
  assert.ok(Math.abs(visitor.z - at) < 0.05)
  assert.ok(Math.abs((world.tick - began) / 60 - visitor.pause) < 0.1)
  until(world, () => visitor.state === 'boarding')
  const plan = world.stops[world.index].visitors[world.visitors.length - 1]
  assert.ok(Math.abs(visitor.age + plan.delay - arrival(plan)) < 0.15)
})

test('a press while the doors open shuts them from where they are', () => {
  const world = createWorld(6)
  until(world, (now) => now.phase === 'opening' && now.door > 0.5)
  const half = world.door
  assert.ok(step(world, true).some((event) => event.type === 'close'))
  assert.equal(world.phase, 'closing')
  step(world, false)
  assert.ok(world.door < half && world.door > half - 0.1)
  const events = until(world, (now) => now.phase === 'shut')
  assert.deepEqual(events.at(-1), { type: 'shut', monsters: 0, people: 1, stranded: 0, bonus: 0 })
  assert.equal(world.lost.length, 1)
})

test('someone shut out before appearing is still reported', () => {
  const world = createWorld(6)
  until(world, (now) => now.phase === 'opening')
  step(world, true)
  const events = until(world, (now) => now.phase === 'shut')
  assert.deepEqual(events.at(-1), { type: 'shut', monsters: 0, people: 1, stranded: 0, bonus: 0 })
})

test('only residents with a clear chest wear the pin', () => {
  for (let seed = 1; seed <= 30; seed++)
    for (const plan of createRoute(seed, evenGaits()).flatMap((stop) => stop.visitors))
      if (plan.tell === 'pin') assert.ok(!['courier', 'worker'].includes(plan.cast), plan.cast)
})
