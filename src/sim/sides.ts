import { draw } from './random.ts'
import type { Plan, Room, Visitor } from './types.ts'

const ROOM_X = 2.2
const WALL_X = 1.39
const TURN = 1.05
const OFTEN = 0.75
const SEEN = 4.1
const SLOWER = 0.88
const SLOWEST = 0.78
export const DOOR_Z: Readonly<Record<Exclude<Room, 0>, number>> = { [-1]: -5.1, 1: -7.5 }
const PASS = 0.1
export const DOOR_LEAD = 1

interface Spot {
  x: number
  z: number
}

const straight = (plan: Plan): number => Math.abs(plan.side * ROOM_X - plan.lane) - TURN

export function wayOut(plan: Plan): number {
  return plan.side === 0 ? 0 : straight(plan) + (TURN * Math.PI) / 2
}

export function detour(plan: Plan): number {
  return plan.side === 0 ? 0 : wayOut(plan) - TURN
}

export function spotAt(plan: Plan, walked: number): Spot {
  const first = straight(plan)
  if (walked <= first) return { x: plan.side * (ROOM_X - Math.max(0, walked)), z: plan.start }
  const turned = (walked - first) / TURN
  return {
    x: plan.lane + plan.side * TURN * (1 - Math.sin(turned)),
    z: plan.start + TURN * (1 - Math.cos(turned)),
  }
}

export function inSight(plan: Plan, goal: number): number {
  const hidden = plan.side === 0 ? 0 : ROOM_X - WALL_X
  return (goal - plan.start + detour(plan) - hidden) / plan.speed
}

export function shareWalked(visitor: Visitor, goal: number): number {
  const { side, start, walked, z } = visitor
  const way = wayOut(visitor)
  const gone = side !== 0 && walked < way ? walked : z - start + detour(visitor)
  return gone / (goal - start + detour(visitor))
}

export function throughDoor(plan: Plan, side: Room, slowest = 0): Plan {
  if (side === 0) return plan
  return {
    ...plan,
    side,
    speed: Math.max(Math.min(plan.speed, slowest), plan.speed * SLOWER),
    start: DOOR_Z[side] + PASS,
    delay: plan.delay + DOOR_LEAD,
  }
}

export function sideDoor(plan: Plan, seed: number, index: number, goal: number, pace = 0): Plan {
  const first = draw(Math.imul(seed + 17, 0x2545f491) + index * 7919)
  if (first.value > OFTEN) return plan
  const options = ([-1, 1] as const)
    .map((side) => throughDoor(plan, side, pace * SLOWEST))
    .filter((option) => inSight(option, goal) > SEEN)
  return options[Math.floor(draw(first.seed).value * options.length)] ?? plan
}
