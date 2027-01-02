import { EXIT_OPEN, glide } from '../sim/descent.ts'
import { GROUND_FLOOR } from '../sim/route.ts'

export const DOOR_HALF = 0.62
export const DOOR_TOP = 2.15
export const SEAM = -0.06
export const LEAF_SLIDE = 0.63
export const STEP_OUT = EXIT_OPEN + 0.3

interface Pane {
  x0: number
  x1: number
  y0: number
  y1: number
}

export const PANE: Pane = { x0: 0.11, x1: 0.51, y0: 0.46, y1: 2.0 }

export interface Build {
  pitch: number
  open: number
  half: number
  depth: number
}

export const HALL: Build = { pitch: 3.2, open: 2.5, half: 1.9, depth: 15.6 }
export const LOBBY: Build = { pitch: 3.9, open: 3.15, half: 3.5, depth: 13 }

interface Levels {
  above: number
  below: number
}

export function levelsAt(share: number, pitch: number): Levels {
  const fallen = glide(share) * pitch
  return { above: fallen, below: fallen - pitch }
}

export function mirrorsAbove(above: number, eye: number): boolean {
  return eye - above > 0.2
}

export type Part = 'cabin' | 'plates' | 'outside' | 'shell'

export function partOf(near: number, far: number, low: number, high: number): Part {
  if (far > 0.04) return near > SEAM - 0.01 ? 'cabin' : 'shell'
  const flat = (a: number, b: number, at: number): boolean => Math.abs(a - at) < 0.002 && Math.abs(b - at) < 0.002
  if (flat(near, far, -0.065)) return 'plates'
  if (near > -0.16 && flat(low, high, DOOR_TOP)) return 'plates'
  return 'outside'
}

export function floorName(floor: number): string {
  return Math.round(floor) <= GROUND_FLOOR ? 'G' : String(Math.round(floor))
}

export function roll(floor: number): { from: number; to: number; share: number } {
  const from = Math.ceil(floor - 1e-6)
  const fallen = from - floor
  const share = Math.min(1, Math.max(0, (fallen - 0.35) / 0.3))
  return { from, to: from - 1, share: share * share * (3 - 2 * share) }
}
