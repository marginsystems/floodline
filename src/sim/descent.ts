import { GROUND_FLOOR } from './route.ts'
import type { Stop, World } from './types.ts'

export const TRAVEL_TIME = 2.6
const FIRST_WAIT = 0.8
export const EXIT_OPEN = 1.2
const RAMP = 0.32
const TOP_SPEED = 1 / (1 - RAMP)
export const SNAG_AT = 0.72 * TRAVEL_TIME
const SNAG_PULL = 0.9
const SNAG_STOPS = [4, 5, 6]
export const SNAG = { thud: 0.95, crawl: 1.75, drop: 2.5, gone: 3.5, resume: 4 }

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

export function snagStop(stops: readonly Stop[], seed: number): number {
  const hunted = (index: number): boolean => stops[index]?.visitors.some((plan) => plan.tell === 'stalker') ?? true
  const fit = SNAG_STOPS.filter((index) => !hunted(index) && !hunted(index - 1))
  return fit[Math.abs(Math.trunc(seed)) % fit.length] ?? -1
}

function snags(world: World): boolean {
  return world.phase === 'travel' && world.index === world.snag
}

export function sinceSnag(world: World, clock = world.clock): number {
  return snags(world) ? clock - waitBefore(world) - SNAG_AT : -1
}

function pulled(since: number): number {
  return Math.max(0, since - SNAG.resume)
}

function held(since: number): number {
  const ramp = Math.min(pulled(since), SNAG_PULL)
  return Math.min(Math.max(0, since), SNAG.resume) + ramp - (ramp * ramp) / (2 * SNAG_PULL)
}

export function travelLength(world: World): number {
  return waitBefore(world) + TRAVEL_TIME + (snags(world) ? held(Infinity) : 0)
}

export function travelShare(world: World, clock = world.clock): number {
  if (world.phase !== 'travel') return 1
  return unit((clock - waitBefore(world) - held(sinceSnag(world, clock))) / TRAVEL_TIME)
}

export function travelSpeed(world: World, clock = world.clock): number {
  if (world.phase !== 'travel') return 0
  const since = sinceSnag(world, clock)
  return pace(travelShare(world, clock)) * (since < 0 ? 1 : unit(pulled(since) / SNAG_PULL))
}

export function firstRide(world: World): boolean {
  return world.phase === 'travel' && waitBefore(world) > 0
}

export function targetFloor(world: World): number {
  return world.stops[world.index]?.floor ?? GROUND_FLOOR
}
