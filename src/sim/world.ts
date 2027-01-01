import { createRoute, FIRST_FLOOR, isMonster, LAST_FLOOR } from './route.ts'
import type { SimEvent, Stop, Visitor, World } from './types.ts'

export const STEP = 1 / 60
const START_Z = -9
export const SILL_Z = -0.3
const OPEN_TIME = 0.8
const CLOSE_TIME = 0.32
const TRAVEL_TIME = 1.7
const LINGER = 0.9
const EMPTY_WAIT = 4.2
const CAUGHT_TIME = 1.5

export function createWorld(seed: number): World {
  const stops = createRoute(seed)
  const total = stops.reduce((sum, stop) => sum + stop.visitors.filter((plan) => !isMonster(plan)).length, 0)
  return {
    tick: 0,
    seed,
    phase: 'title',
    clock: 0,
    stops,
    index: -1,
    floor: FIRST_FLOOR + 3,
    door: 0,
    lastDoor: 0,
    visitors: [],
    saved: [],
    lost: [],
    barred: 0,
    retries: 0,
    total,
    killer: null,
    idle: 0,
    nextId: 1,
  }
}

export function currentStop(world: World): Stop | null {
  return world.stops[world.index] ?? null
}

function enter(world: World, phase: World['phase']): void {
  world.phase = phase
  world.clock = 0
}

function arrive(world: World, events: SimEvent[]): void {
  const stop = world.stops[world.index]
  world.floor = stop.floor
  world.idle = 0
  world.visitors = stop.visitors.map((plan) => ({
    ...plan,
    id: world.nextId++,
    x: plan.lane,
    z: START_Z,
    lastX: plan.lane,
    lastZ: START_Z,
    age: -plan.delay,
    stride: 0,
    shown: 0,
    state: 'waiting',
    since: 0,
  }))
  enter(world, 'opening')
  events.push({ type: 'arrive', stop })
}

function become(visitor: Visitor, state: Visitor['state']): void {
  visitor.state = state
  visitor.since = 0
}

function walk(visitor: Visitor, events: SimEvent[]): void {
  const before = Math.floor(visitor.stride)
  visitor.z += visitor.speed * STEP
  visitor.stride += (visitor.speed * STEP) / (visitor.running ? 1.05 : 0.72)
  if (Math.floor(visitor.stride) !== before) events.push({ type: 'step', visitor })
}

function moveVisitor(world: World, visitor: Visitor, events: SimEvent[]): void {
  visitor.age += STEP
  visitor.since += STEP
  if (visitor.state === 'waiting') {
    if (visitor.age < 0) return
    become(visitor, 'walking')
    events.push({ type: 'appear', visitor })
  }
  if (visitor.state === 'walking') {
    walk(visitor, events)
    visitor.x = visitor.lane * Math.min(1, Math.max(0.6, -visitor.z / 3))
    if (isMonster(visitor) && visitor.z >= visitor.revealAt) {
      if (visitor.shown === 0) events.push({ type: 'reveal', visitor })
      visitor.shown = Math.min(1, visitor.shown + STEP * 3.5)
    }
    if (visitor.z < SILL_Z) return
    if (isMonster(visitor)) {
      world.killer = visitor
      enter(world, 'caught')
      events.push({ type: 'caught', visitor })
      return
    }
    become(visitor, 'boarding')
    if (visitor.cast !== 'stalker') world.saved.push(visitor.cast)
    events.push({ type: 'board', visitor })
    return
  }
  if (visitor.state === 'boarding') {
    walk(visitor, events)
    visitor.z += Math.max(0, 2.4 - visitor.speed) * STEP
    const side = visitor.lane < 0 ? -1 : 1
    visitor.x += side * STEP * 1.6
    if (visitor.z > 1.1) become(visitor, 'aboard')
    return
  }
  if (visitor.state === 'barred' && isMonster(visitor) && visitor.z < SILL_Z) {
    visitor.shown = Math.min(1, visitor.shown + STEP * 5)
    visitor.z = Math.min(SILL_Z, visitor.z + 9 * STEP)
    visitor.stride += STEP * 8
    if (visitor.z >= SILL_Z) events.push({ type: 'pound', visitor })
  }
}

function shutOut(world: World): void {
  for (const visitor of world.visitors) {
    if (visitor.state !== 'walking' && visitor.state !== 'waiting') continue
    if (isMonster(visitor)) {
      world.barred++
      if (visitor.state === 'waiting') become(visitor, 'unseen')
      else become(visitor, 'barred')
    } else {
      if (visitor.cast !== 'stalker') world.lost.push(visitor.cast)
      become(visitor, visitor.state === 'waiting' ? 'unseen' : 'barred')
    }
  }
  enter(world, 'closing')
}

function depart(world: World, events: SimEvent[]): void {
  world.index++
  world.visitors = []
  enter(world, 'travel')
  events.push({ type: 'leave' })
}

export function step(world: World, press: boolean): SimEvent[] {
  const events: SimEvent[] = []
  world.tick++
  world.clock += STEP
  world.lastDoor = world.door
  for (const visitor of world.visitors) {
    visitor.lastX = visitor.x
    visitor.lastZ = visitor.z
  }
  switch (world.phase) {
    case 'title':
      if (press) {
        events.push({ type: 'start' })
        depart(world, events)
      }
      break
    case 'travel': {
      const target = world.stops[world.index]?.floor ?? LAST_FLOOR
      const left = Math.max(STEP, TRAVEL_TIME - world.clock)
      world.floor += (target - world.floor) * Math.min(1, STEP / left)
      if (world.clock < TRAVEL_TIME) break
      if (world.index < world.stops.length) arrive(world, events)
      else {
        world.floor = LAST_FLOOR
        enter(world, 'escaped')
        events.push({ type: 'escaped' })
      }
      break
    }
    case 'opening':
      world.door = Math.min(1, world.clock / OPEN_TIME)
      for (const visitor of world.visitors) moveVisitor(world, visitor, events)
      if (world.door >= 1) enter(world, 'open')
      break
    case 'open': {
      if (press) {
        events.push({ type: 'close' })
        shutOut(world)
        break
      }
      for (const visitor of world.visitors) {
        moveVisitor(world, visitor, events)
        if (world.killer) break
      }
      if (world.killer) break
      const busy = world.visitors.some((visitor) => visitor.state === 'waiting' || visitor.state === 'walking')
      if (!busy) world.idle += STEP
      if (world.idle > (world.visitors.length ? LINGER : EMPTY_WAIT)) {
        events.push({ type: 'close' })
        shutOut(world)
      }
      break
    }
    case 'closing':
      world.door = Math.max(0, 1 - world.clock / CLOSE_TIME)
      for (const visitor of world.visitors) moveVisitor(world, visitor, events)
      if (world.door <= 0) {
        const barred = world.visitors.filter((visitor) => visitor.state === 'barred')
        const monsters = barred.filter(isMonster).length
        enter(world, 'shut')
        events.push({ type: 'shut', monsters, people: barred.length - monsters })
      }
      break
    case 'shut': {
      for (const visitor of world.visitors) moveVisitor(world, visitor, events)
      const angry = world.visitors.some((visitor) => visitor.state === 'barred' && isMonster(visitor))
      if (world.clock > (angry ? 2 : 0.5)) depart(world, events)
      break
    }
    case 'caught':
      if (world.killer) {
        world.killer.since += STEP
        world.killer.shown = 1
      }
      if (world.clock > CAUGHT_TIME) {
        enter(world, 'dead')
        events.push({ type: 'dead' })
      }
      break
    case 'escaped':
      world.door = Math.min(1, world.clock / 1.6)
      break
    case 'dead':
      break
  }
  return events
}

export function retry(world: World): void {
  const again = boarded(world)
  world.saved.splice(world.saved.length - again, again)
  world.retries++
  world.killer = null
  world.door = world.lastDoor = 0
  world.visitors = []
  world.floor = (world.stops[world.index]?.floor ?? FIRST_FLOOR) + 2
  enter(world, 'travel')
}

export function score(world: World): number {
  const out = world.phase === 'escaped'
  const aboard = world.killer ? world.saved.length - boarded(world) : world.saved.length
  const bonus = out ? 500 + (world.saved.length === world.total ? 500 : 0) : 0
  return Math.max(0, aboard * 100 + world.barred * 50 + bonus - world.retries * 300)
}

function boarded(world: World): number {
  return world.visitors.filter((v) => v.state === 'boarding' || v.state === 'aboard').length
}
