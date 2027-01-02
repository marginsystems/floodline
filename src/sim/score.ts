import type { World } from './types.ts'

export const RESCUE_POINTS = 100
export const BARRED_POINTS = 50
const STREAK_STEP = 10
const STREAK_MOST = 40
const RETRY_COST = 300

interface Rank {
  grade: string
  name: string
}

const RANKS: readonly (Rank & { from: number })[] = [
  { from: 1, grade: 'S', name: 'Keeper of Marrow House' },
  { from: 0.85, grade: 'A', name: 'Steady hand' },
  { from: 0.65, grade: 'B', name: 'Night operator' },
  { from: 0.4, grade: 'C', name: 'Shaken survivor' },
  { from: 0.01, grade: 'D', name: 'Nervous rookie' },
]
const NOBODY: Rank = { grade: 'E', name: 'Empty car' }

export function streakBonus(streak: number): number {
  return Math.min(STREAK_MOST, Math.max(0, streak - 1) * STREAK_STEP)
}

export function boarded(world: World): number {
  return world.visitors.filter((v) => v.state === 'boarding' || v.state === 'aboard').length
}

export function score(world: World): number {
  const out = world.phase === 'escaped' || world.phase === 'exiting'
  const aboard = world.killer ? world.saved.length - boarded(world) : world.saved.length
  const bonus = out ? 500 + (world.saved.length >= world.savable ? 500 : 0) : 0
  const earned = aboard * RESCUE_POINTS + world.barred * BARRED_POINTS + world.bonus
  return Math.max(0, earned + bonus - world.retries * RETRY_COST)
}

export function rank(world: World): Rank {
  if (!world.saved.length || !world.savable) return NOBODY
  const share = Math.max(0.01, (world.saved.length - world.retries) / world.savable)
  return RANKS.find((entry) => share >= entry.from) ?? NOBODY
}
