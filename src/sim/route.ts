import { draw } from './random.ts'
import type { Cast, Gait, Gaits, Mood, Person, Plan, Stop, Stride, Tell } from './types.ts'

export const PEOPLE: readonly Person[] = ['nurse', 'clerk', 'elder', 'guard', 'hoodie', 'courier', 'lady', 'worker']
export const GROUND_FLOOR = 1
export const SILL_Z = -0.3
const FARTHEST = -11
const DEEPEST = -13.5
export const EASE = 4

type Kind = 'one' | 'pair' | 'late' | 'mimic' | 'chase' | 'empty' | 'decoy' | 'hesitant' | 'ambush'

interface Beat {
  kind: Kind
  tell?: Tell
  hint?: string
}

const OPENING: readonly Beat[] = [
  { kind: 'one', hint: 'Let the living in. Do nothing.' },
  { kind: 'mimic', tell: 'twist', hint: 'That is not a person. Close the doors.' },
  { kind: 'hesitant' },
  { kind: 'mimic', tell: 'neck', hint: 'Watch the shape before the light finds it.' },
]

const MIDDLE: readonly Beat[] = [
  { kind: 'pair' },
  { kind: 'mimic', tell: 'mirror' },
  { kind: 'hesitant' },
  { kind: 'chase' },
  { kind: 'mimic', tell: 'eyes' },
  { kind: 'empty' },
  { kind: 'mimic', tell: 'stretch' },
  { kind: 'late' },
  { kind: 'mimic', tell: 'hollow' },
  { kind: 'decoy', tell: 'twist' },
  { kind: 'hesitant' },
  { kind: 'ambush' },
  { kind: 'pair' },
]

const FINALE: Beat = { kind: 'chase', hint: 'Last stop. Wait for them.' }

export const FIRST_FLOOR = GROUND_FLOOR + OPENING.length + MIDDLE.length + 1

const TELLS: readonly Tell[] = ['twist', 'neck', 'stretch', 'mirror', 'hollow', 'eyes']
const MOODS: readonly Mood[] = ['calm', 'cold', 'calm', 'alarm', 'cold', 'dark']
const STALLERS: readonly Tell[] = ['eyes', 'stretch', 'mirror']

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
  const stop = plan.pause > 0 ? plan.pause + plan.speed / EASE : 0
  return plan.delay + stop + (SILL_Z - plan.start) / plan.speed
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
  const beats = [...OPENING, ...early, ...late, FINALE]
  const staller = STALLERS[Math.floor(chance() * STALLERS.length)]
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
        pauseAt: 0,
        pause: 0,
      }
    }
    const behind = (lead: Plan, follow: Plan, gap: number): Plan => {
      const start = Math.min(lead.start, startFor(follow.speed, arrival(lead) + gap))
      const travel = arrival({ ...follow, start, delay: 0 })
      return { ...follow, start, delay: Math.max(0, arrival(lead) + gap - travel) }
    }
    const hesitate = (plan: Plan, share: number): Plan => ({
      ...plan,
      pauseAt: plan.start + (SILL_Z - plan.start) * share,
      pause: between(0.9, 1.3),
    })
    const hunter = (speed: number, start: number, lane: number, delay = 0): Plan => ({
      cast: 'stalker',
      tell: 'stalker',
      delay,
      speed,
      start,
      lane,
      revealAt: -20,
      running: true,
      pauseAt: 0,
      pause: 0,
    })
    const tell = beat.tell ?? TELLS[Math.floor(chance() * TELLS.length)]
    const side = chance() < 0.5 ? -1 : 1
    const wait = between(0.1, 0.5)
    let visitors: Plan[] = []
    if (beat.kind === 'one') visitors = [walker('none', wait)]
    if (beat.kind === 'late') visitors = [walker('none', 2.4)]
    if (beat.kind === 'hesitant') visitors = [hesitate(walker('none', wait), 0.45)]
    if (beat.kind === 'mimic') {
      const plan = walker(tell, wait)
      const room = (plan.revealAt - 0.5 - plan.start) / (SILL_Z - plan.start)
      visitors = [tell === staller ? hesitate(plan, Math.min(0.45, room)) : plan]
    }
    if (beat.kind === 'ambush') {
      const speed = gaits.stalker.run.speed * 0.9
      visitors = [hunter(speed, startFor(speed, 2.4), side * 0.2, 1.8)]
    }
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
      const due = arrival(runner) + 1.8 - hard * 0.5
      const natural = gaits.stalker.run.speed
      const chase = Math.min(natural * 1.2, Math.max(natural * 0.8, (SILL_Z - DEEPEST) / (due - wait)))
      const from = Math.max(DEEPEST, SILL_Z - chase * (due - wait))
      visitors = [runner, hunter(chase, from, -side * 0.3, Math.max(0, due - (SILL_Z - from) / chase))]
    }
    const drawn = MOODS[Math.floor(chance() * MOODS.length)]
    const blackout = beat.kind === 'ambush' || (beat.kind === 'hesitant' && i >= OPENING.length + early.length)
    const mood: Mood = i < 2 ? 'calm' : beat.kind === 'chase' ? 'alarm' : blackout ? 'blackout' : drawn
    return { floor: FIRST_FLOOR - i, mood, visitors, hint: beat.hint ?? '' }
  })
}
