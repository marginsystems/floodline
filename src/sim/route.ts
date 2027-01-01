import { draw } from './random.ts'
import type { Mood, Person, Plan, Stop, Tell } from './types.ts'

export const PEOPLE: readonly Person[] = ['nurse', 'clerk', 'granny', 'guard', 'coat', 'worker']
export const FIRST_FLOOR = 31
export const LAST_FLOOR = 1

type Kind = 'one' | 'pair' | 'late' | 'mimic' | 'chase' | 'empty' | 'decoy'

interface Beat {
  kind: Kind
  tell?: Tell
  hint?: string
}

const OPENING: readonly Beat[] = [
  { kind: 'one', hint: 'Let the living in. Do nothing.' },
  { kind: 'mimic', tell: 'twist', hint: 'That is not a person. Close the doors.' },
  { kind: 'one', hint: '' },
  { kind: 'mimic', tell: 'neck', hint: 'Watch the shape before the light finds it.' },
]

const MIDDLE: readonly Beat[] = [
  { kind: 'pair' },
  { kind: 'mimic', tell: 'mirror' },
  { kind: 'one' },
  { kind: 'chase' },
  { kind: 'mimic', tell: 'eyes' },
  { kind: 'empty' },
  { kind: 'mimic', tell: 'stretch' },
  { kind: 'late' },
  { kind: 'mimic', tell: 'hollow' },
  { kind: 'decoy', tell: 'twist' },
  { kind: 'one' },
  { kind: 'chase' },
  { kind: 'mimic' },
  { kind: 'pair' },
]

const TELLS: readonly Tell[] = ['twist', 'neck', 'stretch', 'mirror', 'hollow', 'eyes']
const MOODS: readonly Mood[] = ['calm', 'cold', 'calm', 'alarm', 'cold', 'dark']
const PACE: Readonly<Record<Person, number>> = {
  nurse: 1.05,
  clerk: 1,
  granny: 0.78,
  guard: 0.95,
  coat: 1.12,
  worker: 0.97,
}

export function isMonster(plan: Plan): boolean {
  return plan.tell !== 'none'
}

export function createRoute(seed: number): Stop[] {
  let state = seed
  const chance = (): number => {
    const next = draw(state)
    state = next.seed
    return next.value
  }
  const between = (low: number, high: number): number => low + (high - low) * chance()
  const shuffle = <T>(items: readonly T[]): T[] => {
    const out = [...items]
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(chance() * (i + 1))
      ;[out[i], out[j]] = [out[j], out[i]]
    }
    return out
  }
  let bag: Person[] = []
  let previous: Person | null = null
  const person = (): Person => {
    if (!bag.length) {
      bag = shuffle(PEOPLE)
      if (bag[bag.length - 1] === previous) bag.reverse()
    }
    previous = bag.pop() ?? 'nurse'
    return previous
  }

  const early = shuffle(MIDDLE.slice(0, 7))
  const late = shuffle(MIDDLE.slice(7))
  const beats = [...OPENING, ...early, ...late]
  return beats.map((beat, i) => {
    const hard = i / (beats.length - 1)
    const speed = 1.45 + hard * 0.75
    const walker = (tell: Tell, delay: number, lane = between(-0.25, 0.25)): Plan => {
      const cast = person()
      return {
        cast,
        tell,
        delay,
        speed: speed * PACE[cast] * between(0.94, 1.06),
        lane,
        revealAt: tell === 'none' ? 0 : -5 + hard * 1.1 + between(-0.2, 0.2),
        running: false,
      }
    }
    const tell = beat.tell ?? TELLS[Math.floor(chance() * TELLS.length)]
    const side = chance() < 0.5 ? -1 : 1
    const wait = between(0.1, 0.6)
    let visitors: Plan[] = []
    if (beat.kind === 'one') visitors = [walker('none', wait)]
    if (beat.kind === 'late') visitors = [walker('none', 2.6)]
    if (beat.kind === 'mimic') visitors = [walker(tell, wait)]
    if (beat.kind === 'pair') visitors = [walker('none', wait, side * 0.36), walker('none', wait + 0.9, -side * 0.36)]
    if (beat.kind === 'decoy')
      visitors = [
        { ...walker('none', wait, side * 0.3), speed },
        { ...walker(tell, wait + 2.2, -side * 0.3), speed },
      ]
    if (beat.kind === 'chase') {
      const runner = { ...walker('none', wait, side * 0.45), speed: 2.9 + hard * 0.5, running: true }
      const gap = 1.75 - hard * 0.5
      const hunter: Plan = {
        cast: 'stalker',
        tell: 'stalker',
        delay: wait + gap,
        speed: runner.speed,
        lane: -side * 0.45,
        revealAt: -20,
        running: true,
      }
      visitors = [runner, hunter]
    }
    const span = FIRST_FLOOR - LAST_FLOOR
    const floor = FIRST_FLOOR - Math.round((i / (beats.length - 1)) * span)
    const mood: Mood = i < 2 ? 'calm' : beat.kind === 'chase' ? 'alarm' : MOODS[Math.floor(chance() * MOODS.length)]
    return { floor, mood, visitors, hint: beat.hint ?? '' }
  })
}
