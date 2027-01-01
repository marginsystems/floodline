import { isMonster } from './sim/route.ts'
import type { Plan, Tell, World } from './sim/types.ts'
import { SILL_Z, step } from './sim/world.ts'

export interface Director {
  stage(tell: Tell, z: number, cast?: Plan['cast']): void
  skip(index: number): void
  hold(on: boolean): void
  advance(seconds: number): void
}

export function seek(world: World, index: number): void {
  if (world.phase === 'title') step(world, true)
  world.index = index
  world.phase = 'travel'
  world.clock = 0
  world.door = world.lastDoor = 0
  world.visitors = []
  world.killer = null
  world.floor = world.stops[index].floor + 1
}

export function arrange(world: World, tell: Tell, cast?: Plan['cast']): void {
  const index = Math.max(
    0,
    world.stops.findIndex((stop) => stop.visitors.some((plan) => plan.tell === tell)),
  )
  const stop = world.stops[index]
  const plan = stop.visitors.find((item) => item.tell === tell) ?? stop.visitors[0]
  if (tell !== 'stalker') stop.visitors = [{ ...plan, cast: cast ?? plan.cast, delay: 0, lane: 0.1 }]
  seek(world, index)
}

export function autopilot(world: World): boolean {
  if (world.phase === 'title') return true
  if (world.phase !== 'open') return false
  const coming = world.visitors
    .filter((visitor) => visitor.state === 'walking' || visitor.state === 'waiting')
    .sort((a, b) => (SILL_Z - a.z) / a.speed - (SILL_Z - b.z) / b.speed)
  const first = coming[0]
  return first !== undefined && isMonster(first) && first.z > -2.2
}
