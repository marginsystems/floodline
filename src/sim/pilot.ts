import { isMonster, SILL_Z } from './route.ts'
import type { Visitor, World } from './types.ts'

function eta(visitor: Visitor): number {
  const wait = Math.max(0, visitor.pause - visitor.paused)
  const speed = visitor.pause > 0 && visitor.gait !== 'creep' ? visitor.speed : visitor.velocity
  return Math.max(0, -visitor.age) + wait + (SILL_Z - visitor.z) / Math.max(0.1, speed)
}

export function pilot(world: World, margin: number): boolean {
  if (world.phase === 'title') return true
  if (world.phase !== 'open') return false
  const coming = world.visitors
    .filter((visitor) => visitor.state === 'walking' || visitor.state === 'waiting')
    .sort((a, b) => eta(a) - eta(b))
  const first = coming[0]
  return first !== undefined && isMonster(first) && first.shown > 0.5 && eta(first) < margin
}
