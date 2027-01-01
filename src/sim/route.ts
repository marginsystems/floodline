import { draw } from './random.ts'
import type { Cast, Gait, Gaits, Mood, Person, Plan, Stop, Stride, Tell } from './types.ts'

export const PEOPLE: readonly Person[] = ['nurse', 'clerk', 'elder', 'guard', 'hoodie', 'courier', 'lady', 'worker']
export const GROUND_FLOOR = 1
export const SILL_Z = -0.3
const FARTHEST = -11
const DEEPEST = -13.5
export const EASE = 4
export const LUNGE_AT = SILL_Z - 1.2
export const LUNGE_TIME = 0.3

type Kind = 'one' | 'pair' | 'late' | 'mimic' | 'chase' | 'empty' | 'decoy' | 'hesitant' | 'ambush'

interface Beat {
  kind: Kind
  tell?: Tell
  hint?: string
}

const OPENING: readonly Beat[] = [
  { kind: 'one', hint: 'Let the living in. Do nothing.' },
  { kind: 'mimic', tell: 'eyes', hint: 'Its eyes glow. Close the doors before it changes.' },
  { kind: 'hesitant' },
  { kind: 'mimic', tell: 'hollow', hint: 'Look at the water. It has no reflection.' },
]

const MIDDLE: readonly Beat[] = [
  { kind: 'pair' },
  { kind: 'mimic', tell: 'mirror' },
  { kind: 'hesitant' },
  { kind: 'chase' },
  { kind: 'mimic', tell: 'neck' },
  { kind: 'empty' },
  { kind: 'mimic', tell: 'drift' },
  { kind: 'late' },
  { kind: 'mimic', tell: 'stretch' },
  { kind: 'decoy' },
  { kind: 'hesitant' },
  { kind: 'ambush' },
  { kind: 'pair' },
]

const FINALE: Beat = { kind: 'chase', hint: 'Last stop. Wait for them.' }

export const FIRST_FLOOR = GROUND_FLOOR + OPENING.length + MIDDLE.length + 1

export const TELLS: readonly Tell[] = ['eyes', 'hollow', 'mirror', 'neck', 'stretch', 'drift']
const MOODS: readonly Mood[] = ['calm', 'cold', 'calm', 'alarm', 'cold', 'dark']
const PAUSERS: readonly Tell[] = ['neck', 'stretch', 'mirror']
const RETURNS: readonly Tell[] = ['eyes', 'hollow', 'mirror', 'neck']
const LOOSE_ARMS: readonly Person[] = ['clerk', 'guard', 'lady', 'worker', 'nurse']
const UNHURRIED: readonly Person[] = ['clerk', 'guard', 'lady', 'worker', 'hoodie']

export function isMonster(plan: Plan): boolean {
  return plan.tell !== 'none'
}

export function isMimic(plan: Plan): boolean {
  return isMonster(plan) && plan.tell !== 'stalker'
}

export function gaitOf(plan: Plan): Gait {
  return plan.running ? 'run' : 'walk'
}

export function exposure(plan: Plan): number {
  const stop = plan.pause > 0 ? plan.pause + plan.speed / EASE : 0
  return stop + ((isMimic(plan) ? plan.revealAt : SILL_Z) - plan.start) / plan.speed
}

export function arrival(plan: Plan): number {
  return plan.delay + exposure(plan) + (isMimic(plan) ? LUNGE_TIME : 0)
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
  const person = (among: readonly Person[] = PEOPLE): Person => {
    if (!bag.length) {
      bag = shuffle(PEOPLE)
      if (bag[bag.length - 1] === previous) bag.reverse()
    }
    const fits = bag.findLastIndex((who) => among.includes(who))
    if (fits < 0) {
      const spare = among.filter((who) => who !== previous)
      previous = spare[Math.floor(chance() * spare.length)]
    } else previous = bag.splice(fits, 1)[0]
    return previous
  }

  const early = shuffle(MIDDLE.slice(0, 7))
  const late = shuffle(MIDDLE.slice(7))
  const beats = [...OPENING, ...early, ...late, FINALE]
  const pauser = PAUSERS[Math.floor(chance() * PAUSERS.length)]
  return beats.map((beat, i) => {
    const hard = i / (beats.length - 1)
    const hurry = 1 + hard * 0.1
    const approach = beat.hint && beat.kind === 'mimic' ? 7.5 : 6.6 - hard * 1
    const startFor = (speed: number, seconds: number): number => Math.max(FARTHEST, SILL_Z - speed * seconds)
    const walker = (
      tell: Tell,
      delay: number,
      lane = between(-0.25, 0.25),
      cast: Cast = person(tell === 'stretch' ? LOOSE_ARMS : PEOPLE),
    ): Plan => {
      const speed = gaits[cast].walk.speed * hurry * between(0.97, 1.03)
      return {
        cast,
        tell,
        delay,
        speed,
        start: startFor(speed, approach),
        lane,
        revealAt: tell === 'none' ? 0 : LUNGE_AT,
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
    const tell = beat.tell ?? RETURNS[Math.floor(chance() * RETURNS.length)]
    const side = chance() < 0.5 ? -1 : 1
    const wait = between(0.1, 0.5)
    let visitors: Plan[] = []
    if (beat.kind === 'one') visitors = [walker('none', wait)]
    if (beat.kind === 'late') visitors = [walker('none', 2.4)]
    if (beat.kind === 'hesitant') visitors = [hesitate(walker('none', wait), 0.45)]
    if (beat.kind === 'mimic') {
      const plan = beat.hint ? walker(tell, wait, between(-0.25, 0.25), person(UNHURRIED)) : walker(tell, wait)
      visitors = [tell === pauser ? hesitate(plan, 0.45) : plan]
    }
    if (beat.kind === 'ambush') {
      const speed = gaits.stalker.run.speed * 0.9
      visitors = [hunter(speed, startFor(speed, 2.4), side * 0.2, 1.8)]
    }
    if (beat.kind === 'pair' || beat.kind === 'decoy') {
      const lead = walker('none', wait, side * 0.38)
      const follow = walker(beat.kind === 'pair' ? 'none' : tell, 0, -side * (beat.kind === 'pair' ? 0.38 : 0.25))
      visitors = [lead, behind(lead, follow, beat.kind === 'pair' ? 1.1 : 3.2)]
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
