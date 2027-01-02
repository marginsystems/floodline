import { LANDED, leap, PRY, pryBeats, pryGap, prySince, pryStops } from './assail.ts'
import { EXIT_OPEN, glide, sinceSnag, SNAG, snagStop, targetFloor, travelLength, travelShare } from './descent.ts'
import { closes, closeSide, playTrick, stillPanel, tidy, trickStops, turnPanel } from './panel.ts'
import {
  createRoute,
  EASE,
  evenGaits,
  FIRST_FLOOR,
  gaitOf,
  GROUND_FLOOR,
  isMimic,
  isMonster,
  LUNGE_TIME,
  reachable,
  SILL_Z,
  START_TIME,
} from './route.ts'
import { boarded, streakBonus } from './score.ts'
import { DOOR_LEAD, spotAt, wayOut } from './sides.ts'
import type { Gaits, Plan, Side, SimEvent, Stop, Visitor, VisitorState, World } from './types.ts'

export const STEP = 1 / 60
const OPEN_TIME = 0.9
const CLOSE_TIME = 0.32
export const HELD_TIME = 0.5
const GRIP_X = 0.06
const CLEAR_Z = -3
const LINGER = 1.1
const EMPTY_WAIT = 4
const CAUGHT_TIME = 1.7
export const HALT_Z = -0.62
const PANE_X = 0.31
const DOORWAY_X = 1
const BOARD_LENGTH = 2.3
const EXIT_FROM = 2.9
const EXIT_TO = -16
const EXIT_GAP = 1.05
const EXIT_LIMIT = 12
const MOST_LEAVING = 7
const CALLED_TIME = 0.25
const EVEN_STEPS = [0, 0.5]
const MID_STEP = 0.22

export function createWorld(seed: number, gaits: Gaits = evenGaits()): World {
  const stops = createRoute(seed, gaits)
  const total = stops.reduce((sum, stop) => sum + stop.visitors.filter((plan) => !isMonster(plan)).length, 0)
  const savable = stops.reduce((sum, stop) => sum + reachable(stop.visitors).length, 0)
  const snag = snagStop(stops, seed)
  const pries = pryStops(stops, seed, snag)
  return {
    tick: 0,
    seed,
    phase: 'title',
    clock: 0,
    gaits,
    stops,
    index: -1,
    floor: FIRST_FLOOR + 1,
    door: 0,
    lastDoor: 0,
    visitors: [],
    coming: [],
    saved: [],
    lost: [],
    barred: 0,
    retries: 0,
    streak: 0,
    best: 0,
    bonus: 0,
    total,
    savable,
    killer: null,
    idle: 0,
    nextId: 1,
    snag,
    pries,
    panel: stillPanel(),
    tricks: trickStops(stops, seed, snag, pries),
  }
}

export function currentStop(world: World): Stop | null {
  return world.stops[world.index] ?? null
}

const clamp = (x: number, low = 0, high = 1): number => Math.min(high, Math.max(low, x))
const ease = (t: number): number => {
  const u = clamp(t)
  return u * u * (3 - 2 * u)
}

function enter(world: World, phase: World['phase']): void {
  world.phase = phase
  world.clock = 0
}

function laneAt(plan: Plan, z: number): number {
  return plan.lane * (0.55 + 0.45 * ease((-z - 0.3) / 3))
}

function spawn(world: World, plan: Plan, x: number, z: number, yaw: number, velocity: number): Visitor {
  const id = world.nextId++
  const gait = gaitOf(plan)
  const { steps = EVEN_STEPS } = world.gaits[plan.cast][gait]
  const stride = (steps[id % steps.length] + MID_STEP) % 1
  return {
    ...plan,
    id,
    x,
    z,
    lastX: x,
    lastZ: z,
    yaw,
    lastYaw: yaw,
    velocity,
    gait,
    age: -plan.delay,
    stride,
    lastStride: stride,
    shown: 0,
    state: 'waiting',
    since: 0,
    fromX: x,
    fromZ: z,
    along: 0,
    walked: 0,
    halted: false,
    paused: 0,
    prying: false,
    called: false,
  }
}

export function summon(world: World): void {
  const plans = world.stops[world.index]?.visitors ?? []
  world.coming = plans.map((plan) => {
    const x = plan.side === 0 ? laneAt(plan, plan.start) : spotAt(plan, 0).x
    const yaw = plan.side === 0 ? 0 : (-plan.side * Math.PI) / 2
    return spawn(world, plan, x, plan.start, yaw, plan.tell === 'stalker' ? plan.speed : 0)
  })
}

const SNAG_BEATS: readonly [number, SimEvent][] = [
  [0, { type: 'halt' }],
  [SNAG.thud, { type: 'thud', close: false }],
  [SNAG.crawl, { type: 'thud', close: true }],
  [SNAG.drop, { type: 'drop' }],
  [SNAG.resume, { type: 'resume' }],
]

function arrive(world: World, events: SimEvent[]): void {
  const stop = world.stops[world.index]
  if (world.index === world.snag) world.snag = -1
  world.floor = stop.floor
  world.idle = 0
  world.visitors = world.coming
  world.coming = []
  enter(world, 'opening')
  events.push({ type: 'arrive', stop })
}

function become(visitor: Visitor, state: VisitorState): void {
  visitor.state = state
  visitor.since = 0
  visitor.fromX = visitor.x
  visitor.fromZ = visitor.z
  visitor.along = 0
}

function moveTo(world: World, visitor: Visitor, x: number, z: number, events: SimEvent[]): void {
  const dx = x - visitor.x
  const dz = z - visitor.z
  const moved = Math.hypot(dx, dz)
  visitor.x = x
  visitor.z = z
  if (moved < 1e-6) return
  const turn = Math.atan2(Math.sin(Math.atan2(dx, dz) - visitor.yaw), Math.cos(Math.atan2(dx, dz) - visitor.yaw))
  visitor.yaw += turn * (1 - Math.exp(-10 * STEP))
  const { cycle, steps = EVEN_STEPS } = world.gaits[visitor.cast][visitor.gait]
  const before = visitor.stride
  visitor.stride += moved / cycle
  if (steps.some((at) => Math.floor(visitor.stride - at) !== Math.floor(before - at)))
    events.push({ type: 'step', visitor })
}

function comeOut(visitor: Visitor, events: SimEvent[]): void {
  if (visitor.side !== 0 && visitor.age < 0) {
    if (visitor.age <= -DOOR_LEAD) events.push({ type: 'creak', visitor })
    visitor.age = 0
  }
  visitor.x = visitor.lastX = visitor.fromX = Math.max(-DOORWAY_X, Math.min(DOORWAY_X, visitor.x))
}

function leaveRoom(world: World, visitor: Visitor, events: SimEvent[]): boolean {
  const way = wayOut(visitor)
  if (visitor.walked >= way) return false
  visitor.walked += visitor.velocity * STEP
  const { x, z } = spotAt(visitor, Math.min(visitor.walked, way))
  moveTo(world, visitor, x, z, events)
  return true
}

function forward(world: World, visitor: Visitor, events: SimEvent[]): void {
  if (leaveRoom(world, visitor, events)) return
  const z = visitor.z + visitor.velocity * STEP
  moveTo(world, visitor, laneAt(visitor, z), z, events)
}

export function hesitating(visitor: Visitor): boolean {
  return visitor.state === 'walking' && visitor.paused > 0 && visitor.paused < visitor.pause
}

function adjustSpeed(visitor: Visitor): void {
  if (visitor.shown > 0) return
  const resumed = visitor.pause > 0 && visitor.paused >= visitor.pause
  const gain = resumed ? EASE : visitor.speed / START_TIME
  const faster = Math.min(visitor.speed, visitor.velocity + gain * STEP)
  if (visitor.pause <= 0 || resumed) {
    visitor.velocity = faster
    return
  }
  const left = visitor.pauseAt - visitor.z
  if (visitor.paused > 0 || left <= 0.01) {
    visitor.velocity = 0
    visitor.paused += STEP
    return
  }
  visitor.velocity = Math.min(faster, Math.max(0.2, Math.sqrt(2 * EASE * left)))
}

function sideOf(visitor: Visitor): number {
  return visitor.lane < 0 ? -1 : 1
}

function assail(world: World, visitor: Visitor, events: SimEvent[]): void {
  if (visitor.halted) {
    if (prySince(visitor) >= 0) visitor.x = visitor.lastX = sideOf(visitor) * GRIP_X
    return
  }
  const share = leap(visitor.since)
  visitor.gait = 'run'
  visitor.shown = Math.min(1, visitor.shown + STEP * 20)
  visitor.velocity = 0
  visitor.yaw = visitor.lastYaw = visitor.yaw * (1 - share)
  visitor.x = visitor.lastX = visitor.fromX + (sideOf(visitor) * GRIP_X - visitor.fromX) * share
  visitor.z = visitor.lastZ = visitor.fromZ + (HALT_Z - visitor.fromZ) * share
  if (visitor.since < LANDED || world.door > 0) return
  visitor.halted = true
  visitor.since = 0
  visitor.x = visitor.lastX = sideOf(visitor) * PANE_X
  events.push({ type: 'pound', visitor })
}

function approachDoor(world: World, visitor: Visitor, events: SimEvent[]): void {
  if (visitor.halted || leaveRoom(world, visitor, events)) return
  const left = HALT_Z - visitor.z
  const brake = Math.sqrt(Math.max(0, 2 * 3 * left))
  const faster = Math.min(visitor.speed, visitor.velocity + EASE * STEP)
  visitor.velocity = Math.min(faster, Math.max(0.35, brake))
  if (left <= visitor.velocity * STEP) {
    visitor.velocity = 0
    visitor.halted = true
    visitor.since = 0
    if (world.phase !== 'travel') events.push({ type: 'knock', visitor })
    return
  }
  const z = visitor.z + visitor.velocity * STEP
  const pane = sideOf(visitor) * PANE_X
  const x = visitor.x + (pane - visitor.x) * Math.min(1, (visitor.velocity * STEP) / Math.max(left, 0.4) + 0.01)
  moveTo(world, visitor, x, z, events)
}

function seize(world: World, visitor: Visitor, events: SimEvent[]): void {
  world.killer = visitor
  enter(world, 'caught')
  events.push({ type: 'caught', visitor })
}

function rush(world: World, visitor: Visitor, events: SimEvent[]): void {
  const share = leap(visitor.since)
  visitor.shown = Math.min(1, visitor.shown + STEP * 20)
  visitor.velocity = 0
  visitor.yaw = visitor.lastYaw = visitor.yaw * (1 - share)
  visitor.x = visitor.lastX = visitor.fromX + (laneAt(visitor, SILL_Z) - visitor.fromX) * share
  visitor.z = visitor.lastZ = visitor.fromZ + (SILL_Z - visitor.fromZ) * share
  if (visitor.since >= CALLED_TIME) seize(world, visitor, events)
}

function callIn(world: World, events: SimEvent[]): void {
  const visitor = world.visitors.find((one) => isMonster(one) && (one.state === 'walking' || one.state === 'waiting'))
  if (!visitor || visitor.called) return
  comeOut(visitor, events)
  if (visitor.state === 'waiting') {
    visitor.age = Math.max(0, visitor.age)
    events.push({ type: 'appear', visitor })
  }
  become(visitor, 'walking')
  visitor.called = true
  visitor.gait = 'run'
  if (visitor.shown === 0) events.push({ type: 'reveal', visitor })
}

function moveVisitor(world: World, visitor: Visitor, events: SimEvent[]): void {
  if (visitor.state === 'unseen') return
  const before = visitor.age
  visitor.age += STEP
  visitor.since += STEP
  if (visitor.side !== 0 && before <= -DOOR_LEAD && visitor.age > -DOOR_LEAD) events.push({ type: 'creak', visitor })
  if (visitor.state === 'waiting') {
    if (visitor.age < 0) return
    become(visitor, world.phase === 'exiting' || world.phase === 'escaped' ? 'leaving' : 'walking')
    events.push({ type: 'appear', visitor })
  }
  switch (visitor.state) {
    case 'walking': {
      if (visitor.called) {
        rush(world, visitor, events)
        return
      }
      adjustSpeed(visitor)
      if (isMonster(visitor) && visitor.z >= visitor.revealAt) {
        if (visitor.shown === 0) {
          events.push({ type: 'reveal', visitor })
          if (isMimic(visitor)) {
            visitor.gait = 'run'
            visitor.velocity = Math.max(visitor.velocity, (SILL_Z - visitor.z) / LUNGE_TIME)
          }
        }
        visitor.shown = Math.min(1, visitor.shown + STEP * (isMimic(visitor) ? 10 : 3))
      }
      forward(world, visitor, events)
      if (visitor.z < SILL_Z) return
      if (isMonster(visitor)) {
        seize(world, visitor, events)
        return
      }
      become(visitor, 'boarding')
      if (visitor.cast !== 'stalker') world.saved.push({ cast: visitor.cast, floor: world.floor })
      events.push({ type: 'board', visitor })
      return
    }
    case 'boarding': {
      const calm = world.gaits[visitor.cast].walk.speed * 1.3
      if (visitor.gait === 'run' && visitor.along > 0.5) {
        visitor.velocity = Math.max(calm, visitor.velocity - 8 * STEP)
        if (visitor.velocity < calm * 1.4) visitor.gait = 'walk'
      }
      visitor.along += visitor.velocity * STEP
      const t = visitor.along / BOARD_LENGTH
      const x = visitor.fromX + (sideOf(visitor) * 0.85 - visitor.fromX) * ease(t * 1.3)
      moveTo(world, visitor, x, SILL_Z + visitor.along, events)
      if (t >= 1) become(visitor, 'aboard')
      return
    }
    case 'barred':
      if (isMonster(visitor)) assail(world, visitor, events)
      else approachDoor(world, visitor, events)
      return
    case 'leaving': {
      visitor.along += visitor.velocity * STEP
      const z = EXIT_FROM - visitor.along
      moveTo(world, visitor, exitX(visitor.lane, z), z, events)
      if (z < EXIT_TO) become(visitor, 'gone')
      return
    }
    default:
      return
  }
}

function shutOut(world: World, events: SimEvent[]): void {
  let mistakes = 0
  let blocked = false
  for (const visitor of world.visitors) {
    if (isMonster(visitor)) blocked = true
    if (visitor.state !== 'walking' && visitor.state !== 'waiting') continue
    if (isMonster(visitor)) world.barred++
    else if (visitor.cast !== 'stalker') {
      if (blocked) world.lost.push({ cast: visitor.cast, floor: world.floor, stranded: true })
      else {
        mistakes++
        world.lost.push({ cast: visitor.cast, floor: world.floor })
      }
    }
    become(visitor, visitor.state === 'waiting' && !isMonster(visitor) ? 'unseen' : 'barred')
  }
  for (const visitor of world.visitors)
    if (visitor.state === 'barred' && isMonster(visitor)) {
      const taken = (side: number): boolean =>
        world.visitors.some(
          (other) => other !== visitor && other.state === 'barred' && other.z > CLEAR_Z && sideOf(other) === side,
        )
      if (taken(sideOf(visitor)) && !taken(-sideOf(visitor))) visitor.lane = -visitor.lane || -0.1
      visitor.prying = world.pries.includes(world.index)
      comeOut(visitor, events)
      events.push({ type: 'snap', visitor })
    }
  if (world.visitors.length) {
    world.streak = mistakes > 0 ? 0 : world.streak + 1
    world.best = Math.max(world.best, world.streak)
    world.bonus += streakBonus(world.streak)
  }
  events.push({ type: 'close' })
  enter(world, 'closing')
}

function strain(world: World, events: SimEvent[]): void {
  const visitor = world.visitors.find((one) => prySince(one) >= 0)
  if (!visitor) return
  const since = prySince(visitor)
  world.door = pryGap(since)
  events.push(...pryBeats(visitor, since - STEP, since))
}

function depart(world: World, events: SimEvent[]): void {
  world.index++
  tidy(world.panel, events)
  world.visitors = world.visitors.filter((visitor) => visitor.state === 'barred' || visitor.state === 'unseen')
  summon(world)
  enter(world, 'travel')
  events.push({ type: 'leave' })
}

function exitX(lane: number, z: number): number {
  const outside = ease((-z - 0.5) / 3.5)
  return 0.2 + lane * 0.1 + (lane * 0.5 + 0.2) * outside
}

function reachGround(world: World, events: SimEvent[]): void {
  world.floor = GROUND_FLOOR
  enter(world, 'exiting')
  const cast = world.saved.map((rescue) => rescue.cast)
  const first = [...new Set(cast)]
  const rest = cast.filter((who, i) => cast.indexOf(who) !== i)
  const pace = (who: Plan['cast']): number => Math.max(1.1, world.gaits[who].walk.speed * 1.15)
  const file = [...first, ...rest].slice(0, MOST_LEAVING).sort((a, b) => pace(b) - pace(a))
  world.visitors = file.map((cast, i) => {
    const lane = (i % 2 ? -1 : 1) * (0.4 + ((i * 7) % 5) / 8)
    const plan: Plan = {
      cast,
      tell: 'none',
      delay: 1 + i * EXIT_GAP,
      speed: pace(cast),
      start: EXIT_FROM,
      lane,
      revealAt: 0,
      running: false,
      pauseAt: 0,
      pause: 0,
      side: 0,
    }
    return spawn(world, plan, exitX(lane, EXIT_FROM), EXIT_FROM, Math.PI, plan.speed)
  })
  events.push({ type: 'ground' })
}

const PUSHABLE: ReadonlySet<World['phase']> = new Set(['title', 'travel', 'opening', 'open', 'closing', 'shut'])

export function step(world: World, press: boolean, side: Side = closeSide(world)): SimEvent[] {
  const events: SimEvent[] = []
  const before = world.clock
  const shuts = press && closes(world, side)
  if (press && PUSHABLE.has(world.phase)) events.push({ type: 'push', side })
  turnPanel(world.panel, STEP)
  world.tick++
  world.clock += STEP
  world.lastDoor = world.door
  for (const visitor of world.visitors) {
    visitor.lastX = visitor.x
    visitor.lastZ = visitor.z
    visitor.lastYaw = visitor.yaw
    visitor.lastStride = visitor.stride
  }
  switch (world.phase) {
    case 'title':
      if (press) {
        events.push({ type: 'start' })
        depart(world, events)
      }
      break
    case 'travel': {
      world.floor = targetFloor(world) + 1 - glide(travelShare(world))
      for (const visitor of world.visitors) if (visitor.state === 'barred') moveVisitor(world, visitor, events)
      strain(world, events)
      for (const [at, event] of SNAG_BEATS)
        if (sinceSnag(world, before) < at && sinceSnag(world) >= at) events.push(event)
      if (world.clock < travelLength(world)) break
      if (world.index < world.stops.length) arrive(world, events)
      else reachGround(world, events)
      break
    }
    case 'opening':
      if (shuts) {
        shutOut(world, events)
        break
      }
      if (press) world.panel.called = true
      world.door = Math.min(1, world.clock / OPEN_TIME)
      for (const visitor of world.visitors) moveVisitor(world, visitor, events)
      if (world.door >= 1) enter(world, 'open')
      break
    case 'open': {
      if (shuts) {
        shutOut(world, events)
        break
      }
      if (press || world.panel.called) callIn(world, events)
      world.panel.called = false
      playTrick(world, events)
      for (const visitor of world.visitors) {
        moveVisitor(world, visitor, events)
        if (world.killer) break
      }
      if (world.killer) break
      const busy = world.visitors.some((visitor) => visitor.state === 'waiting' || visitor.state === 'walking')
      if (!busy) world.idle += STEP
      if (world.idle > (world.visitors.length ? LINGER : EMPTY_WAIT)) shutOut(world, events)
      break
    }
    case 'closing': {
      const held = world.visitors.some((visitor) => visitor.state === 'barred' && isMonster(visitor))
      world.door = Math.max(0, world.door - STEP / (held ? HELD_TIME : CLOSE_TIME))
      for (const visitor of world.visitors) moveVisitor(world, visitor, events)
      if (world.door <= 0) {
        const out = world.visitors.filter((visitor) => visitor.state === 'barred' || visitor.state === 'unseen')
        const monsters = out.filter(isMonster).length
        const stranded = world.lost.filter((rescue) => rescue.stranded && rescue.floor === world.floor).length
        const bonus = world.visitors.length ? streakBonus(world.streak) : 0
        enter(world, 'shut')
        events.push({ type: 'shut', monsters, people: out.length - monsters - stranded, stranded, bonus })
      }
      break
    }
    case 'shut': {
      for (const visitor of world.visitors) moveVisitor(world, visitor, events)
      strain(world, events)
      const barred = world.visitors.filter((visitor) => visitor.state === 'barred')
      const angry = barred.find((visitor) => isMonster(visitor))
      const near = barred.find((visitor) => visitor.halted || visitor.z > -4)
      const wait = angry ?? near
      const patience = angry?.prying ? PRY.from + PRY.leave : angry ? 1.5 : 1.3
      const done = !wait || (wait.halted && wait.since > patience) || world.clock > 4
      if (world.clock > 0.5 && done) depart(world, events)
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
    case 'exiting': {
      world.door = Math.min(1, world.clock / EXIT_OPEN)
      for (const visitor of world.visitors) moveVisitor(world, visitor, events)
      const last = world.visitors[world.visitors.length - 1]
      const over = last ? last.z < -4 || world.clock > EXIT_LIMIT : world.clock > 2.5
      if (over || (press && world.clock > 1.5)) {
        enter(world, 'escaped')
        world.door = 1
        events.push({ type: 'escaped' })
      }
      break
    }
    case 'escaped':
      for (const visitor of world.visitors) moveVisitor(world, visitor, events)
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
  world.streak = 0
  world.killer = null
  world.panel = stillPanel()
  world.door = world.lastDoor = 0
  world.visitors = []
  world.floor = (world.stops[world.index]?.floor ?? FIRST_FLOOR) + 1
  summon(world)
  enter(world, 'travel')
}
