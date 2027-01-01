import { GROUND_FLOOR, isMonster } from './sim/route.ts'
import type { Cast, Mood, Rescue, Tell, World } from './sim/types.ts'
import { step } from './sim/world.ts'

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
  skip(index: number): void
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
  world.floor = (world.stops[index]?.floor ?? GROUND_FLOOR) + 1
}

export function arrange(world: World, { tell, cast, mood, running, stop: at, start, revealAt, lane }: Staging): void {
  const index =
    at ??
    Math.max(
      0,
      world.stops.findIndex((stop) => stop.visitors.some((plan) => plan.tell === tell)),
    )
  const stop = world.stops[index]
  const plan = stop.visitors.find((item) => item.tell === tell) ?? stop.visitors[0]
  stop.mood = mood ?? stop.mood
  stop.hint = ''
  if (tell === 'stalker') {
    seek(world, index)
    return
  }
  const who = cast ?? plan.cast
  const gait = running ? 'run' : 'walk'
  stop.visitors = [
    {
      ...plan,
      cast: who,
      tell,
      speed: world.gaits[who][gait].speed * (running ? 1 : 1.1),
      start: start ?? (running ? -10.5 : -8),
      revealAt: tell === 'none' ? 0 : (revealAt ?? -4.6),
      delay: 0,
      lane: lane ?? 0.1,
      running: running ?? false,
    },
  ]
  seek(world, index)
}

export function finish(world: World, saved: number): void {
  const everyone: Rescue[] = world.stops.flatMap((stop) =>
    stop.visitors.flatMap((plan) =>
      isMonster(plan) || plan.cast === 'stalker' ? [] : [{ cast: plan.cast, floor: stop.floor }],
    ),
  )
  world.saved = everyone.slice(0, saved)
  world.lost = everyone.slice(saved)
  world.barred = world.stops.reduce((sum, stop) => sum + stop.visitors.filter(isMonster).length, 0)
  seek(world, world.stops.length)
}
