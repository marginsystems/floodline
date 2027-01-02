import { isMimic, isMonster, SILL_Z } from './route.ts'
import { detour } from './sides.ts'
import type { Visitor, World } from './types.ts'

function eta(visitor: Visitor): number {
  const wait = Math.max(0, visitor.pause - visitor.paused)
  const speed = visitor.shown === 0 ? visitor.speed : visitor.velocity
  const goal = isMimic(visitor) ? visitor.revealAt : SILL_Z
  const ahead = goal - visitor.z + Math.max(0, detour(visitor) - visitor.walked)
  return Math.max(0, -visitor.age) + wait + ahead / Math.max(0.1, speed)
}

export function pilot(world: World, margin: number): boolean {
  if (world.phase === 'title') return true
  if (world.phase !== 'open') return false
  const coming = world.visitors
    .filter((visitor) => visitor.state === 'walking' || visitor.state === 'waiting')
    .sort((a, b) => eta(a) - eta(b))
  const first = coming[0]
  if (first === undefined || !isMonster(first) || eta(first) >= margin) return false
  return isMimic(first) ? first.state === 'walking' : first.shown > 0.5
}
