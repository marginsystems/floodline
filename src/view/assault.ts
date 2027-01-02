import { mix, smooth } from '../math.ts'
import { PANE } from './levels.ts'

export const POUNDING = 1.5
const WRIST_DEPTH = 0.055
const LIFT = 0.2
export const BLACKOUT_AT = 1.18
export const MOUTH_DEPTH = 0.205

export interface Contact {
  key: number
  x: number
  y: number
  left: boolean
  down?: boolean
}

interface Beat {
  duration: number
  hits: readonly number[]
}

interface Reach {
  x: number
  y: number
  z: number
}

export function blows({ duration, hits }: Beat, left: boolean): number[] {
  const all: number[] = []
  for (let start = 0; start < POUNDING; start += Math.max(0.2, duration))
    for (const hit of hits) if (start + hit * duration < POUNDING) all.push(start + hit * duration)
  const own = all.filter((_, i) => (i % 2 === 0) === left)
  return own.length ? own : [left ? 0.12 : 0.26]
}

export function lifted(since: number, times: readonly number[]): number {
  const next = times.find((at) => at > since)
  if (next === undefined) return 0
  const fall = 1 - smooth(next - 0.07, next, since)
  return next === times[0] ? fall : smooth(next - 0.26, next - 0.12, since) * fall
}

export function palmOnGlass(side: number, left: boolean, headHeight: number, lift: number): Reach {
  const middle = (side * (PANE.x0 + PANE.x1)) / 2
  const out = left ? 1 : -1
  return {
    x: middle + out * mix(0.125, 0.15, lift),
    y: Math.min(PANE.y1 - 0.24, headHeight - (left ? 0.2 : 0.3)) + lift * 0.1,
    z: -WRIST_DEPTH - lift * LIFT,
  }
}

export function palmBelow(side: number, left: boolean, headHeight: number, lift: number): Reach {
  const middle = (side * (PANE.x0 + PANE.x1)) / 2
  const out = left ? -1 : 1
  return {
    x: middle + out * mix(0.125, 0.17, lift),
    y: Math.max(PANE.y0 + 0.24, headHeight - (left ? 0.3 : 0.38)) + lift * 0.3,
    z: -WRIST_DEPTH - lift * 0.4,
  }
}

export function swallowed(clock: number): number {
  return smooth(0.92, BLACKOUT_AT, clock)
}

export function gapToLens(clock: number): number {
  const closer = mix(mix(0.62, 0.45, smooth(SEEN_AT, SEEN_AT + 0.08, clock)), 0.34, smooth(0.5, 0.58, clock))
  return mix(closer, MOUTH_DEPTH + 0.01, swallowed(clock))
}

type Entrance = 'front' | 'side' | 'above' | 'below'
const ENTRANCES: readonly Entrance[] = ['side', 'front', 'below', 'above']
const ENTRIES: Readonly<Record<Entrance, readonly [x: number, y: number, roll: number]>> = {
  front: [0, 0, 0.12],
  side: [0.5, 0.06, 1.15],
  above: [-0.12, 0.46, -3.5],
  below: [-0.16, -0.5, -0.75],
}
export const SEEN_AT = 0.1

export function entranceOf(seed: number, retries: number): Entrance {
  return ENTRANCES[((seed >>> 0) + retries) % ENTRANCES.length]
}

export function entering(entrance: Entrance, clock: number): { x: number; y: number; roll: number } {
  const [x, y, roll] = ENTRIES[entrance]
  const away = 1 - smooth(SEEN_AT - 0.02, SEEN_AT + 0.1, clock)
  const held = 1 - smooth(0.46, 0.56, clock)
  return { x: x * away, y: y * away, roll: roll * (0.25 * away + 0.75 * held) }
}

export function onPane(x: number, y: number): boolean {
  const across = Math.abs(x)
  return across > PANE.x0 && across < PANE.x1 && y > PANE.y0 && y < PANE.y1
}
