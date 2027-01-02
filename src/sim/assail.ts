import { draw } from './random.ts'
import { isMonster } from './route.ts'
import type { SimEvent, Stop, Visitor } from './types.ts'

export const HOPS: readonly (readonly [at: number, share: number])[] = [
  [0.05, 0.45],
  [0.11, 0.8],
  [0.17, 1],
]
export const LANDED = HOPS[HOPS.length - 1][0]
export const PRY = { from: 0.85, leave: 2.05, slip: 2.5, slam: 2.62, calm: 2.72 }
const HEAVES: readonly (readonly [at: number, from: number, to: number])[] = [
  [0.34, 0, 0.16],
  [0.76, 0.14, 0.24],
  [1.16, 0.21, 0.33],
  [1.58, 0.29, 0.42],
]
const HEAVE_TIME = 0.08
const SEED_SHIFT = 0x5eed
const SECOND_SHARE = 0.4
const SECOND_AWAY = 3

const between = (a: number, b: number, k: number): number => a + (b - a) * k

export function leap(since: number): number {
  return HOPS.reduce((share, [at, to]) => (since >= at ? to : share), 0)
}

export function pryGap(since: number): number {
  if (since >= PRY.slip)
    return between(HEAVES[HEAVES.length - 1][1], 0, Math.min(1, (since - PRY.slip) / (PRY.slam - PRY.slip)))
  const index = HEAVES.findLastIndex(([at]) => since >= at)
  if (index < 0) return 0
  const [at, from, to] = HEAVES[index]
  const rise = Math.min(1, (since - at) / HEAVE_TIME)
  const until = HEAVES[index + 1]?.[0] ?? PRY.slip
  const back = HEAVES[index + 1]?.[1] ?? from
  const sag = Math.min(1, Math.max(0, (since - at - HEAVE_TIME) / (until - at - HEAVE_TIME)))
  return since - at < HEAVE_TIME ? between(from, to, rise) : between(to, back, sag)
}

export function prySince(visitor: Visitor): number {
  return visitor.prying && visitor.halted ? visitor.since - PRY.from : -1
}

export function straining(visitors: readonly Visitor[]): number {
  return Math.max(-1, ...visitors.map(prySince).filter((since) => since < PRY.calm))
}

export function pryBeats(visitor: Visitor, before: number, now: number): SimEvent[] {
  const passed = (at: number): boolean => before < at && now >= at
  const events: SimEvent[] = passed(0) ? [{ type: 'pry', visitor }] : []
  HEAVES.forEach(([at], i) => {
    if (passed(at)) events.push({ type: 'heave', strength: (i + 1) / HEAVES.length })
  })
  if (passed(PRY.slam)) events.push({ type: 'slam', visitor })
  return events
}

export function pryStops(stops: readonly Stop[], seed: number, snag: number): number[] {
  const fit = stops.flatMap(({ visitors, hint }, index) =>
    visitors.some(isMonster) && (!hint || index === stops.length - 1) && index !== snag && index !== snag - 1
      ? [index]
      : [],
  )
  if (!fit.length) return []
  const first = draw(seed ^ SEED_SHIFT)
  const twice = draw(first.seed)
  const other = draw(twice.seed)
  const one = fit[Math.floor(first.value * fit.length)]
  const rest = fit.filter((index) => Math.abs(index - one) >= SECOND_AWAY)
  if (twice.value >= SECOND_SHARE || !rest.length) return [one]
  return [one, rest[Math.floor(other.value * rest.length)]].sort((a, b) => a - b)
}
