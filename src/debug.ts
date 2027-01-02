import { arrival, GROUND_FLOOR, inWater, isMonster, LUNGE_AT, reachable, SILL_Z } from './sim/route.ts'
import { stillPanel } from './sim/panel.ts'
import { streakBonus } from './sim/score.ts'
import type { Cast, Mood, Plan, Rescue, Room, Stop, Tell, World } from './sim/types.ts'
import { throughDoor } from './sim/sides.ts'
import { step, summon } from './sim/world.ts'

export interface Staging {
  tell: Tell
  z: number
  cast?: Cast
  mood?: Mood
  running?: boolean
  stop?: number
  start?: number
  revealAt?: number
  closed?: boolean
  lane?: number
  alone?: boolean
  pause?: number
  played?: boolean
  puddle?: boolean
  pry?: boolean
  side?: Room
  swap?: boolean
}

export interface Angle {
  from: [number, number, number]
  to: [number, number, number]
  look: [number, number, number]
  fov: number
  seconds: number
  follow?: 'look' | 'ride'
}

export interface Director {
  angle(angle: Angle | null): void
  stage(staging: Staging): void
  skip(index: number, played?: boolean): void
  finish(saved: number): void
  hold(on: boolean): void
  advance(seconds: number): void
  frame(seconds: number): void
  auto(on: boolean): void
  loaded(): Promise<void>
}

export function seek(world: World, index: number): void {
  if (world.phase === 'title') step(world, true)
  world.index = index
  world.phase = 'travel'
  world.clock = 0
  world.door = world.lastDoor = 0
  world.visitors = []
  world.killer = null
  world.snag = -1
  world.panel = stillPanel()
  world.floor = (world.stops[index]?.floor ?? GROUND_FLOOR) + 1
  summon(world)
}

const planned = new WeakMap<World, Stop[]>()

function route(world: World): Stop[] {
  const known = planned.get(world) ?? world.stops.map((stop) => ({ ...stop }))
  planned.set(world, known)
  return known
}

function residents(stops: Stop[]): Rescue[] {
  return stops.flatMap((stop) =>
    reachable(stop.visitors).flatMap((plan) =>
      plan.cast === 'stalker' ? [] : [{ cast: plan.cast, floor: stop.floor }],
    ),
  )
}

function stranded(stops: Stop[]): Rescue[] {
  return stops.flatMap((stop) =>
    stop.visitors
      .slice(reachable(stop.visitors).length)
      .flatMap((plan) =>
        isMonster(plan) || plan.cast === 'stalker' ? [] : [{ cast: plan.cast, floor: stop.floor, stranded: true }],
      ),
  )
}

function tally(world: World, stops: Stop[]): void {
  world.barred = stops.reduce((sum, stop) => sum + stop.visitors.filter(isMonster).length, 0)
  const floors = stops.filter((stop) => stop.visitors.length).length
  world.best = world.lost.some((r) => !r.stranded) ? Math.min(world.saved.length, 6) : floors
  world.streak = world.best
  world.bonus = 0
  for (let i = 1; i <= world.best; i++) world.bonus += streakBonus(i)
}

export function catchUp(world: World, index: number): void {
  const before = route(world).slice(0, index)
  world.saved = residents(before)
  world.lost = stranded(before)
  tally(world, before)
}

export function arrange(
  world: World,
  {
    tell,
    cast,
    mood,
    running,
    stop: at,
    start,
    revealAt,
    lane,
    alone,
    pause,
    played,
    puddle,
    pry,
    swap,
    side,
  }: Staging,
): void {
  route(world)
  const index =
    at ??
    Math.max(
      0,
      world.stops.findIndex(
        (stop) =>
          stop.visitors.some((plan) => plan.tell === tell) &&
          (tell !== 'stalker' || (stop.visitors.length === 1) === (alone ?? false)),
      ),
    )
  world.pries = pry ? [index] : []
  world.tricks = swap ? [{ index, who: 0, swaps: true, share: 0.45 }] : []
  const stop = world.stops[index]
  const plan = stop.visitors.find((item) => item.tell === tell) ?? stop.visitors[0]
  if (played) catchUp(world, index)
  stop.mood = mood ?? stop.mood
  stop.hint = ''
  stop.puddle = puddle ?? inWater(tell)
  if (tell === 'stalker' && !alone) {
    if (cast && stop.visitors[0]) {
      const [lead, ...rest] = stop.visitors
      const speed = world.gaits[cast].run.speed
      const runner = throughDoor({ ...lead, cast, speed, start: start ?? lead.start, delay: 0 }, side ?? 0)
      stop.visitors = [
        runner,
        ...rest.map((item) => ({ ...item, delay: 0, start: SILL_Z - item.speed * (arrival(runner) + 1.3) })),
      ]
    }
    seek(world, index)
    return
  }
  const who = alone ? 'stalker' : (cast ?? plan.cast)
  const gait = running ? 'run' : 'walk'
  const from = start ?? (running ? -10.5 : -8)
  const visitor: Plan = {
    ...plan,
    cast: who,
    tell,
    speed: world.gaits[who][gait].speed * (running ? 1 : 1.1),
    start: from,
    revealAt: tell === 'none' ? 0 : (revealAt ?? (alone ? -20 : LUNGE_AT)),
    delay: 0,
    lane: lane ?? 0.1,
    running: running ?? false,
    pauseAt: 0,
    pause: pause ?? 0,
    side: 0,
  }
  const ready = throughDoor(visitor, side ?? 0)
  stop.visitors = [{ ...ready, pauseAt: ready.start + 2 }]
  seek(world, index)
}

export function finish(world: World, saved: number): void {
  const everyone = residents(route(world))
  world.saved = everyone.slice(0, saved)
  world.lost = [...everyone.slice(saved), ...stranded(route(world))]
  tally(world, route(world))
  seek(world, world.stops.length)
}
