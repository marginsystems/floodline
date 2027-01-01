import assert from 'node:assert/strict'
import test from 'node:test'
import { pilot } from '../src/sim/pilot.ts'
import { PEOPLE } from '../src/sim/route.ts'
import type { Visitor, World } from '../src/sim/types.ts'
import { createWorld, step } from '../src/sim/world.ts'
import { greeting, lineFor, speaksOnReveal, type Moment } from '../src/view/lines.ts'

function first(world: World): Visitor {
  while (!world.visitors.some((v) => v.state === 'walking')) step(world, pilot(world, 1))
  return world.visitors[0]
}

test('every resident has something to say at every moment', () => {
  const world = createWorld(3)
  const visitor = first(world)
  const moments: Moment[] = ['call', 'doubt', 'flee', 'thanks', 'plea', 'unmasked']
  for (const cast of PEOPLE)
    for (const moment of moments) assert.ok((lineFor(world, { ...visitor, cast }, moment)?.text.length ?? 0) > 3)
  assert.equal(lineFor(world, { ...visitor, cast: 'stalker', tell: 'stalker' }, 'call'), null)
})

test('a mimic greets exactly like the resident it copies', () => {
  const world = createWorld(3)
  const visitor = { ...first(world), age: 2 }
  const copy: Visitor = { ...visitor, tell: 'mirror' }
  world.visitors = [copy]
  assert.equal(greeting(world, copy), 'call')
  assert.deepEqual(lineFor(world, copy, 'call'), lineFor(world, visitor, 'call'))
  assert.equal(speaksOnReveal(copy), false)
  assert.equal(speaksOnReveal({ ...visitor, tell: 'hollow' }), false)
})

test('a hesitating resident speaks when stopping', () => {
  const world = createWorld(3)
  const visitor = { ...first(world), age: 2, pause: 1, paused: 0 }
  world.visitors = [visitor]
  assert.equal(greeting(world, visitor), null)
  visitor.paused = 0.1
  assert.equal(greeting(world, visitor), 'doubt')
})
