import assert from 'node:assert/strict'
import test from 'node:test'
import { seek } from '../src/debug.ts'
import { closeSide, FLICK, lampLevel } from '../src/sim/panel.ts'
import { pilot } from '../src/sim/pilot.ts'
import { evenGaits, exposure, inWater, isMimic, isMonster } from '../src/sim/route.ts'
import { score } from '../src/sim/score.ts'
import type { Gaits, SimEvent, Trick, Visitor, World } from '../src/sim/types.ts'
import { createWorld, retry, STEP, step } from '../src/sim/world.ts'

const quick: Gaits = {
  ...evenGaits(),
  elder: { walk: { speed: 0.9, cycle: 1 }, run: { speed: 2.6, cycle: 2 }, creep: { speed: 1, cycle: 1.4 } },
  nurse: { walk: { speed: 1.9, cycle: 1.7 }, run: { speed: 3.8, cycle: 2.6 }, creep: { speed: 1.8, cycle: 2 } },
}

function until(world: World, done: (world: World) => boolean, limit = 3000): SimEvent[] {
  const events: SimEvent[] = []
  for (let i = 0; i < limit && !done(world); i++) events.push(...step(world, false))
  assert.ok(done(world), `never happened, the phase is ${world.phase}`)
  return events
}

const wait = (world: World, seconds: number): void => {
  for (let i = 0; i < Math.round(seconds / STEP); i++) step(world, false)
}

function visit(world: World, trick: Trick): Visitor {
  seek(world, trick.index)
  until(world, (now) => now.phase === 'open')
  return world.visitors[trick.who]
}

function harmless(seed = 5): World {
  const world = createWorld(seed)
  seek(
    world,
    world.stops.findIndex(({ visitors }) => !visitors.some(isMonster)),
  )
  until(world, (now) => now.phase === 'open')
  return world
}

test('two floors of every ride swap the buttons, one in each half, and never a floor that teaches', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const { stops, tricks } = createWorld(seed, quick)
    const swaps = tricks.filter((trick) => trick.swaps)
    assert.equal(swaps.length, 2, `seed ${seed} swaps ${swaps.length} times`)
    const middle = (stops.findIndex(({ hint }) => !hint) + stops.length - 1) / 2
    assert.ok(swaps[0].index < middle && swaps[1].index >= middle, `seed ${seed} swaps twice in one half`)
    assert.equal(new Set(tricks.map(({ index }) => index)).size, tricks.length)
    for (const { index, who, swaps: real } of tricks) {
      assert.equal(stops[index].hint, '')
      assert.ok(!stops[index].visitors.some((plan) => plan.tell === 'stalker'))
      if (real) assert.ok(isMimic(stops[index].visitors[who]))
    }
  }
})

test('the lamps blink without a swap on harmless floors and beside another mimic too', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const { stops, tricks } = createWorld(seed)
    const blinks = tricks.filter((trick) => !trick.swaps)
    assert.ok(blinks.some(({ index }) => !stops[index].visitors.some(isMonster)))
    assert.ok(blinks.some(({ index }) => stops[index].visitors.some(isMimic)))
  }
})

test('the swap comes midway through the walk, long before the change, and changes no sign', () => {
  for (const gaits of [evenGaits(), quick])
    for (let seed = 1; seed <= 12; seed++) {
      const world = createWorld(seed, gaits)
      for (const trick of world.tricks.filter(({ swaps }) => swaps)) {
        const mimic = visit(world, trick)
        until(world, () => mimic.state === 'walking')
        const set = world.tick
        const events = until(world, () => world.panel.swapped)
        assert.equal(events.filter((event) => event.type === 'flicker').length, 1)
        assert.ok(exposure(mimic) > 4)
        assert.ok((world.tick - set) * STEP > 1.2, `seed ${seed} swaps after ${(world.tick - set) * STEP} s`)
        const swapped = world.tick
        until(world, () => mimic.shown > 0)
        assert.ok((world.tick - swapped) * STEP > 1.8, `seed ${seed} leaves ${(world.tick - swapped) * STEP} s`)
      }
    }
})

test('the lamps go dark for the swap and are back a quarter of a second later', () => {
  const world = createWorld(4)
  const trick = world.tricks.find(({ swaps }) => swaps)
  assert.ok(trick)
  visit(world, trick)
  until(world, () => world.panel.flick >= 0)
  const began = world.tick
  let last = closeSide(world)
  while (world.panel.flick >= 0) {
    step(world, false)
    if (closeSide(world) !== last) assert.ok(lampLevel(world.panel) < 0.15)
    last = closeSide(world)
    if ((world.tick - began) * STEP >= FLICK.lit) assert.ok(lampLevel(world.panel) > 0.99)
  }
  assert.equal(last, 'left')
})

test('the place where the close button was lets the monster in, and the arrows that meet shut it out', () => {
  for (let seed = 1; seed <= 20; seed++)
    for (const side of ['right', 'left'] as const) {
      const world = createWorld(seed, quick)
      const trick = world.tricks.find(({ swaps }) => swaps)
      assert.ok(trick)
      const mimic = visit(world, trick)
      until(world, () => world.panel.swapped && world.panel.flick < 0)
      const events = step(world, true, side)
      assert.ok(events.some((event) => event.type === 'push' && event.side === side))
      if (side === 'left') {
        assert.equal(world.phase, 'closing')
        assert.equal(mimic.state, 'barred')
        const back = until(world, (now) => now.phase === 'open')
        assert.equal(back.filter((event) => event.type === 'flicker').length, 1)
        assert.equal(closeSide(world), 'right')
        continue
      }
      assert.ok(events.some((event) => event.type === 'reveal' && event.visitor === mimic))
      const began = world.tick
      until(world, (now) => now.phase === 'caught')
      assert.ok((world.tick - began) * STEP < 0.35)
      assert.equal(world.killer, mimic)
    }
})

test('a finger already on its way when the buttons swap still shuts the doors', () => {
  for (const side of ['right', 'left'] as const) {
    const world = createWorld(6)
    const trick = world.tricks.find(({ swaps }) => swaps)
    assert.ok(trick)
    visit(world, trick)
    until(world, () => world.panel.swapped)
    wait(world, 0.1)
    step(world, true, side)
    assert.equal(world.phase, 'closing', side)
  }
})

test('the open button does nothing while only residents come', () => {
  const world = harmless()
  const waiting = world.visitors.length
  for (let i = 0; i < 20; i++) {
    step(world, true, 'left')
    wait(world, 0.1)
  }
  until(world, (now) => now.phase === 'closing')
  assert.equal(world.saved.length, waiting)
  assert.equal(world.lost.length, 0)
})

test('the open button calls in whatever monster stands outside, also while the doors still open', () => {
  for (const early of [false, true]) {
    const world = createWorld(9)
    seek(
      world,
      world.stops.findIndex(({ visitors }) => visitors.some(isMimic)),
    )
    until(world, (now) => now.phase === (early ? 'opening' : 'open'))
    step(world, true, 'left')
    until(world, (now) => now.phase === 'caught', 90)
    assert.equal(world.door, 1)
  }
})

test('the order is the usual one again after a retry, and the trick is played once more', () => {
  const world = createWorld(8)
  const trick = world.tricks.find(({ swaps }) => swaps)
  assert.ok(trick)
  visit(world, trick)
  until(world, () => world.panel.swapped && world.panel.flick < 0)
  step(world, true, 'right')
  until(world, (now) => now.phase === 'dead')
  retry(world)
  assert.equal(closeSide(world), 'right')
  until(world, () => world.panel.swapped)
})

test('the automatic player wins every ride through the swaps, for the same score', () => {
  for (let seed = 1; seed <= 15; seed++) {
    const scores = [true, false].map((tricky) => {
      const world = createWorld(seed, quick)
      if (!tricky) world.tricks = []
      step(world, true)
      for (let i = 0; i < 60 * 900 && world.phase !== 'dead' && world.phase !== 'escaped'; i++)
        step(world, pilot(world, 1))
      assert.equal(world.phase, 'escaped', `seed ${seed}`)
      return score(world)
    })
    assert.equal(scores[0], scores[1])
  }
})

test('a swap can hide on a floor with any kind of sign', () => {
  const tells = new Set<boolean>()
  for (let seed = 1; seed <= 60; seed++) {
    const { stops, tricks } = createWorld(seed)
    for (const { index, who, swaps } of tricks) if (swaps) tells.add(inWater(stops[index].visitors[who].tell))
  }
  assert.equal(tells.size, 2)
})
