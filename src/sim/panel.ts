import { draw } from './random.ts'
import { isMimic, isMonster, SILL_Z } from './route.ts'
import { shareWalked } from './sides.ts'
import type { Panel, Side, SimEvent, Stop, Trick, World } from './types.ts'

export const FLICK = { dark: 0.1, lit: 0.25, settled: 0.35 }
const SEED_SHIFT = 0x7a11
const MIDWAY = { from: 0.36, span: 0.12 }
const PLAIN_TRICKS = 2
const MIMIC_TRICKS = 1

export function stillPanel(): Panel {
  return { swapped: false, flick: -1, swaps: false, used: false, called: false }
}

export function closeSide({ panel }: World): Side {
  return panel.swapped ? 'left' : 'right'
}

export function closes(world: World, side: Side): boolean {
  const { flick, swaps } = world.panel
  return side === closeSide(world) || (swaps && flick >= 0)
}

export function lampLevel({ flick }: Panel): number {
  if (flick < 0) return 1
  if (flick < FLICK.dark) return 1 - flick / FLICK.dark
  return Math.min(1, (flick - FLICK.dark) / (FLICK.lit - FLICK.dark))
}

function flicker(panel: Panel, swaps: boolean, events: SimEvent[]): void {
  panel.flick = 0
  panel.swaps = swaps
  events.push({ type: 'flicker' })
}

export function tidy(panel: Panel, events: SimEvent[]): void {
  panel.used = false
  panel.called = false
  if (panel.swapped) flicker(panel, true, events)
}

export function turnPanel(panel: Panel, seconds: number): void {
  if (panel.flick < 0) return
  const before = panel.flick
  panel.flick += seconds
  if (panel.swaps && before < FLICK.dark && panel.flick >= FLICK.dark) panel.swapped = !panel.swapped
  if (panel.flick >= FLICK.settled) panel.flick = -1
}

export function playTrick(world: World, events: SimEvent[]): void {
  const { panel, visitors } = world
  const trick = world.tricks.find(({ index }) => index === world.index)
  const who = trick && visitors[trick.who]
  if (!who || panel.used || who.state !== 'walking' || who.shown > 0) return
  const goal = isMimic(who) ? who.revealAt : SILL_Z
  if (shareWalked(who, goal) < trick.share) return
  panel.used = true
  flicker(panel, trick.swaps, events)
}

export function trickStops(stops: readonly Stop[], seed: number, snag: number, pries: readonly number[]): Trick[] {
  let state = seed ^ SEED_SHIFT
  const chance = (): number => {
    const next = draw(state)
    state = next.seed
    return next.value
  }
  const pick = (from: number[]): number => from.splice(Math.floor(chance() * from.length), 1)[0]
  const plan = (index: number, swaps: boolean): Trick => {
    const { visitors } = stops[index]
    const mimic = visitors.findIndex(isMonster)
    const who = mimic < 0 ? Math.floor(chance() * visitors.length) : mimic
    return { index, who, swaps, share: MIDWAY.from + MIDWAY.span * chance() }
  }
  const open = stops.flatMap(({ hint, visitors }, index) =>
    !hint && visitors.length && !visitors.some((visitor) => visitor.tell === 'stalker') ? [index] : [],
  )
  const mimics = open.filter((index) => stops[index].visitors.some(isMimic))
  const harmless = open.filter((index) => !mimics.includes(index))
  const middle = (stops.findIndex(({ hint }) => !hint) + stops.length - 1) / 2
  const halves = [(index: number) => index < middle, (index: number) => index >= middle]
  const swapped = halves.flatMap((half) => {
    const fit = mimics.filter(half)
    const calm = fit.filter((index) => index !== snag && index !== snag - 1)
    const quiet = calm.filter((index) => !pries.includes(index))
    const choice = [quiet, calm, fit].find((list) => list.length)
    return choice ? [pick([...choice])] : []
  })
  const others = mimics.filter((index) => !swapped.includes(index))
  const blinks = [
    ...Array.from({ length: Math.min(PLAIN_TRICKS, harmless.length) }, () => pick(harmless)),
    ...Array.from({ length: Math.min(MIMIC_TRICKS, others.length) }, () => pick(others)),
  ]
  return [...swapped.map((index) => plan(index, true)), ...blinks.map((index) => plan(index, false))].sort(
    (a, b) => a.index - b.index,
  )
}
