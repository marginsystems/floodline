import assert from 'node:assert/strict'
import test from 'node:test'
import { catchUp, seek } from '../src/debug.ts'
import { reachable } from '../src/sim/route.ts'
import { createWorld } from '../src/sim/world.ts'

test('catching up counts everyone who could be saved on the floors above', () => {
  const world = createWorld(11)
  const index = world.stops.findIndex((stop) => stop.visitors.length === 3)
  const above = world.stops.slice(0, index)
  catchUp(world, index)
  seek(world, index)
  assert.equal(
    world.saved.length,
    above.flatMap((stop) => reachable(stop.visitors).filter((plan) => plan.cast !== 'stalker')).length,
  )
  assert.ok(world.saved.every((rescue) => rescue.floor > world.stops[index].floor))
  assert.equal(world.stops[index].visitors.length, 3)
})
