import { draw } from './random.ts'
import type { Cast, Gait, Gaits, Mood, Person, Plan, Stop, Stride, Tell } from './types.ts'

export const PEOPLE: readonly Person[] = ['nurse', 'clerk', 'elder', 'guard', 'hoodie', 'courier', 'lady', 'worker']
export const GROUND_FLOOR = 1
export const SILL_Z = -0.3
const FARTHEST = -11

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

export const FIRST_FLOOR = GROUND_FLOOR + OPENING.length + MIDDLE.length

const TELLS: readonly Tell[] = ['twist', 'neck', 'stretch', 'mirror', 'hollow', 'eyes']
const MOODS: readonly Mood[] = ['calm', 'cold', 'calm', 'alarm', 'cold', 'dark']

export function isMonster(plan: Plan): boolean {
  return plan.tell !== 'none'
}

function creeps(tell: Tell): boolean {
  return tell === 'twist' || tell === 'neck' || tell === 'stretch'
}

export function gaitOf(plan: Plan, shown: boolean): Gait {
  if (plan.running) return 'run'
  return shown && creeps(plan.tell) ? 'creep' : 'walk'
}

export function arrival(plan: Plan): number {
  return plan.delay + (SILL_Z - plan.start) / plan.speed
}

function stride(speed: number, seconds: number): Stride {
  return { speed, cycle: speed * seconds }
}

export function evenGaits(): Gaits {
  const one = { walk: stride(1.4, 1.05), run: stride(3.2, 0.7), creep: stride(1.3, 1.3) }
  return {
    nurse: one,
    clerk: one,
    elder: one,
    guard: one,
    hoodie: one,
    courier: one,
    lady: one,
    worker: one,
    stalker: one,
  }
}

export function createRoute(seed: number, gaits: Gaits): Stop[] {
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
    const hurry = 1.05 + hard * 0.15
    const window = 2.8 - hard * 1.3
    const approach = 5.6 - hard * 1.2
    const startFor = (speed: number, seconds: number): number => Math.max(FARTHEST, SILL_Z - speed * seconds)
    const walker = (tell: Tell, delay: number, lane = between(-0.25, 0.25), cast: Cast = person()): Plan => {
      const speed = gaits[cast].walk.speed * hurry * between(0.97, 1.03)
      const reach = Math.min(5.5, Math.max(2, speed * window * between(0.95, 1.05)))
      return {
        cast,
        tell,
        delay,
        speed,
        start: startFor(speed, Math.max(approach, window + 2)),
        lane,
        revealAt: tell === 'none' ? 0 : SILL_Z - reach,
        running: false,
      }
    }
    const behind = (lead: Plan, follow: Plan, gap: number): Plan => {
      const start = Math.min(lead.start, startFor(follow.speed, arrival(lead) + gap))
      const travel = (SILL_Z - start) / follow.speed
      return { ...follow, start, delay: Math.max(0, arrival(lead) + gap - travel) }
    }
    const tell = beat.tell ?? TELLS[Math.floor(chance() * TELLS.length)]
    const side = chance() < 0.5 ? -1 : 1
    const wait = between(0.1, 0.5)
    let visitors: Plan[] = []
    if (beat.kind === 'one') visitors = [walker('none', wait)]
    if (beat.kind === 'late') visitors = [walker('none', 2.4)]
    if (beat.kind === 'mimic') visitors = [walker(tell, wait)]
    if (beat.kind === 'pair' || beat.kind === 'decoy') {
      const lead = walker('none', wait, side * 0.38)
      const follow = walker(beat.kind === 'pair' ? 'none' : tell, 0, -side * 0.38)
      visitors = [lead, behind(lead, follow, beat.kind === 'pair' ? 1.1 : 2.6)]
    }
    if (beat.kind === 'chase') {
      const cast = person()
      const speed = gaits[cast].run.speed * (0.95 + hard * 0.15)
      const runner: Plan = {
        ...walker('none', wait, side * 0.45, cast),
        speed,
        start: startFor(speed, 3.2),
        running: true,
      }
      const chase = Math.min(gaits.stalker.run.speed * 1.3, Math.max(gaits.stalker.run.speed * 0.8, speed))
      const hunter: Plan = {
        cast: 'stalker',
        tell: 'stalker',
        delay: 0,
        speed: chase,
        start: FARTHEST,
        lane: -side * 0.45,
        revealAt: -20,
        running: true,
      }
      visitors = [runner, behind(runner, hunter, 1.8 - hard * 0.5)]
    }
    const mood: Mood = i < 2 ? 'calm' : beat.kind === 'chase' ? 'alarm' : MOODS[Math.floor(chance() * MOODS.length)]
    return { floor: FIRST_FLOOR - i, mood, visitors, hint: beat.hint ?? '' }
  })
}
