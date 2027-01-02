import assert from 'node:assert/strict'
import test from 'node:test'
import { SNAG, sinceSnag, TRAVEL_TIME, travelLength, travelShare, travelSpeed } from '../src/sim/descent.ts'
import { pilot } from '../src/sim/pilot.ts'
import { createRoute, evenGaits } from '../src/sim/route.ts'
import type { SimEvent, World } from '../src/sim/types.ts'
import { createWorld, retry, STEP, step } from '../src/sim/world.ts'
import { onPane, palmBelow } from '../src/view/assault.ts'
import { HALL, levelsAt, PANE, SEAM } from '../src/view/levels.ts'
import { BLINKS, hanging, lookUp, slapping, snagLight, stuck } from '../src/view/snag.ts'

const BEATS = ['halt', 'thud', 'thud', 'drop', 'resume']
const beats = (events: readonly SimEvent[]): SimEvent[] => events.filter((event) => BEATS.includes(event.type))

function rideTo(seed: number): World {
  const world = createWorld(seed)
  step(world, true)
  for (let i = 0; i < 60 * 600 && world.index !== world.snag; i++) step(world, pilot(world, 1))
  assert.equal(world.phase, 'travel')
  return world
}

test('the elevator gets stuck once, on the way to the fifth, sixth or seventh stop', () => {
  const picked = new Set<number>()
  for (let seed = 0; seed < 200; seed++) {
    const { snag, stops } = createWorld(seed)
    picked.add(snag)
    for (const index of [snag - 1, snag])
      assert.ok(
        stops[index].visitors.every((plan) => plan.tell !== 'stalker'),
        `seed ${seed}`,
      )
    assert.deepEqual(stops, createRoute(seed, evenGaits()))
  }
  assert.deepEqual(
    [...picked].sort((a, b) => a - b),
    [4, 5, 6],
  )
})

test('every beat comes once and in order, and never again in the same run', () => {
  for (const seed of [1, 2, 3, 4]) {
    const world = createWorld(seed)
    step(world, true)
    const heard: string[] = []
    for (let i = 0; i < 60 * 600 && world.phase !== 'escaped' && world.phase !== 'dead'; i++)
      heard.push(...beats(step(world, pilot(world, 1))).map((event) => event.type))
    assert.equal(world.phase, 'escaped')
    assert.deepEqual(heard, BEATS)
    assert.equal(world.snag, -1)
  }
})

test('the floor is the same one after a retry, without the halt', () => {
  const world = rideTo(3)
  for (let i = 0; i < 60 * 600 && world.phase !== 'dead'; i++) step(world, false)
  assert.equal(world.phase, 'dead')
  retry(world)
  assert.equal(sinceSnag(world), -1)
  assert.equal(travelLength(world), TRAVEL_TIME)
})

test('it stands still while stuck and never moves back', () => {
  const world = rideTo(7)
  const length = travelLength(world)
  assert.ok(length > TRAVEL_TIME + SNAG.resume && length < TRAVEL_TIME + SNAG.resume + 1)
  let last = world.floor
  let ticks = 0
  while (world.phase === 'travel') {
    const since = sinceSnag(world)
    if (since > STEP && since < SNAG.resume - STEP) {
      assert.equal(travelSpeed(world), 0)
      assert.ok(Math.abs(last - world.floor) < 1e-9)
    }
    step(world, false)
    assert.ok(world.floor <= last + 1e-9 && (last - world.floor) * HALL.pitch < 0.05)
    last = world.floor
    ticks++
  }
  assert.ok(Math.abs(ticks * STEP - length) < 0.1)
  assert.equal(world.phase, 'opening')
})

test('nobody on the next floor moves while it hangs there', () => {
  const world = rideTo(9)
  const before = structuredClone(world.coming)
  while (world.phase === 'travel') {
    assert.deepEqual(world.coming, before)
    step(world, true)
  }
})

test('the top of the next doorway hides what hangs above it', () => {
  const world = rideTo(5)
  const { below } = levelsAt(travelShare(world, travelLength(world) / 2), HALL.pitch)
  const lintel = below + HALL.open
  assert.ok(lintel < PANE.y1 && lintel > PANE.y1 - 0.15, `the doorway ends at ${lintel}`)
  assert.equal(hanging(SNAG.crawl), 0)
  assert.equal(hanging(SNAG.drop + 0.4), 1)
  assert.equal(hanging(SNAG.gone + 0.1), 0)
})

test('both hands land on the glass below the face and leave before the dark', () => {
  for (const side of [-1, 1])
    for (const left of [true, false]) {
      const palm = palmBelow(side, left, 1.44, 0)
      assert.ok(onPane(palm.x, palm.y - 0.085))
      assert.ok(Math.sign(palm.x) === side && palm.y < 1.2)
      for (let lift = 0; lift <= 1; lift += 0.1) assert.ok(palmBelow(side, left, 1.44, lift).z < SEAM + 0.01)
    }
  assert.equal(slapping(SNAG.drop, true), 0)
  assert.equal(slapping(SNAG.drop + 0.15, true), 1)
  assert.ok(slapping(SNAG.drop + 0.15, false) < 1)
  assert.equal(slapping(SNAG.drop + 0.3, false), 1)
})

test('the light goes out softly and flickers slowly, never between full and black', () => {
  assert.equal(snagLight(-1), 1)
  assert.equal(snagLight(0), 1)
  assert.ok(snagLight(0.5) < 0.05)
  assert.ok(snagLight(SNAG.gone + 0.3) < 0.05)
  assert.equal(snagLight(SNAG.resume + 1), 1)
  assert.ok(BLINKS.length / (SNAG.gone - SNAG.drop) <= 9)
  for (const level of BLINKS) assert.ok(level >= 0.25 && level < 1)
  for (let t = 0; t < 6; t += STEP) {
    const [from, to] = [snagLight(t), snagLight(t + STEP)]
    assert.ok(Math.abs(to - from) < 0.7)
    if (Math.min(from, to) < 0.1) assert.ok(Math.abs(to - from) < 0.35, `${t}: ${from} to ${to}`)
  }
})

test('the camera looks up at the steps on the roof and back down in time', () => {
  assert.equal(lookUp(0), 0)
  assert.equal(lookUp(SNAG.crawl), 1)
  assert.equal(lookUp(SNAG.drop), 0)
  assert.ok(!stuck(-1) && stuck(0) && stuck(SNAG.drop) && !stuck(SNAG.resume))
})
