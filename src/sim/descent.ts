import { GROUND_FLOOR } from './route.ts'
import type { World } from './types.ts'

export const TRAVEL_TIME = 2.6
const FIRST_WAIT = 0.8
export const EXIT_OPEN = 1.2
const RAMP = 0.32
const TOP_SPEED = 1 / (1 - RAMP)

const unit = (t: number): number => Math.min(1, Math.max(0, t))

function run(u: number): number {
  const k = u / RAMP
  return TOP_SPEED * RAMP * (k * k * k - (k * k * k * k) / 2)
}

export function glide(t: number): number {
  const u = unit(t)
  if (u < RAMP) return run(u)
  if (u > 1 - RAMP) return 1 - run(1 - u)
  return TOP_SPEED * (u - RAMP / 2)
}

export function pace(t: number): number {
  const u = unit(t)
  const k = Math.min(1, Math.min(u, 1 - u) / RAMP)
  return k * k * (3 - 2 * k)
}

function waitBefore(world: World): number {
  return world.index === 0 && world.retries === 0 ? FIRST_WAIT : 0
}

export function travelLength(world: World): number {
  return waitBefore(world) + TRAVEL_TIME
}

export function travelShare(world: World, clock = world.clock): number {
  if (world.phase !== 'travel') return 1
  return unit((clock - waitBefore(world)) / TRAVEL_TIME)
}

export function firstRide(world: World): boolean {
  return world.phase === 'travel' && waitBefore(world) > 0
}

export function targetFloor(world: World): number {
  return world.stops[world.index]?.floor ?? GROUND_FLOOR
}
