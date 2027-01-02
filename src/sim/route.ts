import { draw } from './random.ts'
import { detour, sideDoor } from './sides.ts'
import type { Cast, Gait, Gaits, Mood, Person, Plan, Stop, Stride, Tell } from './types.ts'

export const PEOPLE: readonly Person[] = ['nurse', 'clerk', 'elder', 'guard', 'hoodie', 'courier', 'lady', 'worker']
export const GROUND_FLOOR = 1
export const SILL_Z = -0.3
const FARTHEST = -11
export const DARK_Z = -8.6
const BRISK = 1.45
const DEEPEST = -13.5
export const EASE = 4
export const START_TIME = 0.7
const APART = 0.9
const NEXT_START = 0.5
export const LUNGE_AT = SILL_Z - 1.2
export const LUNGE_TIME = 0.3

type Kind = 'walk' | 'chase' | 'ambush'

interface Beat {
  kind?: Kind
  people?: number
  mimic?: 'body' | 'water' | Tell
  wet?: boolean
  pause?: boolean
  behind?: number
  hint?: string
}

const OPENING: readonly Beat[] = [
  { people: 1, hint: 'Let the living in. Do nothing.' },
  { mimic: 'eyes', hint: 'Its eyes glow. Close the doors before it changes.' },
  { people: 2, wet: true, hint: 'Some floors have a puddle. Check reflections there.' },
]

const EARLY: readonly Beat[] = [
  { people: 1, mimic: 'body' },
  { mimic: 'water', wet: true },
  { people: 3, pause: true },
  { mimic: 'body', pause: true },
  { kind: 'chase' },
]

const LATE: readonly Beat[] = [
  { people: 2, mimic: 'body' },
  { people: 1, mimic: 'water', wet: true },
  { people: 2, pause: true },
  { mimic: 'body' },
  { kind: 'ambush' },
]

const FINALE: Beat = { kind: 'chase', hint: 'Last stop. Wait for them.' }

export const FIRST_FLOOR = GROUND_FLOOR + OPENING.length + EARLY.length + LATE.length + 1

export const TELLS: readonly Tell[] = ['eyes', 'pin', 'neck', 'hollow', 'mirror']
const BODY_TELLS: readonly Tell[] = ['pin', 'neck', 'eyes']
const MOODS: readonly Mood[] = ['calm', 'cold', 'calm', 'cold', 'dark']
const OPEN_CHEST: readonly Person[] = ['clerk', 'guard', 'lady', 'hoodie', 'elder', 'nurse']
const UNHURRIED: readonly Person[] = ['clerk', 'guard', 'lady', 'worker', 'hoodie']
const LANES = [0.3, -0.3, 0.12]

export function isMonster(plan: Plan): boolean {
  return plan.tell !== 'none'
}

export function isMimic(plan: Plan): boolean {
  return isMonster(plan) && plan.tell !== 'stalker'
}

export const STRANDED = 2

export function reachable(visitors: readonly Plan[]): Plan[] {
  const cut = visitors.findIndex(isMonster)
  return cut < 0 ? [...visitors] : visitors.slice(0, cut)
}

function splits(rooms: readonly number[], left: number): number[][] {
  if (!rooms.length) return left === 0 ? [[]] : []
  const [room, ...rest] = rooms
  const out: number[][] = []
  for (let n = 0; n <= Math.min(room, left); n++) for (const tail of splits(rest, left - n)) out.push([n, ...tail])
  return out
}

export function inWater(tell: Tell): boolean {
  return tell === 'hollow' || tell === 'mirror'
}

export function gaitOf(plan: Plan): Gait {
  return plan.running ? 'run' : 'walk'
}

export function exposure(plan: Plan): number {
  const stop = plan.pause > 0 ? plan.pause + plan.speed / EASE : 0
  const start = plan.tell === 'stalker' ? 0 : START_TIME / 2
  return start + stop + ((isMimic(plan) ? plan.revealAt : SILL_Z) - plan.start + detour(plan)) / plan.speed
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

  const sprinkle = (half: readonly Beat[]): Beat[] => {
    const mixed = shuffle(half)
    const chosen = mixed.find((beat) => !beat.kind && !beat.wet)
    return mixed.map((beat) => (beat === chosen ? { ...beat, wet: true } : beat))
  }
  const mixed = [...OPENING, ...sprinkle(EARLY), ...sprinkle(LATE), FINALE]
  const crowds = mixed.filter((beat) => beat.mimic && beat.people)
  const options = splits(
    crowds.map((beat) => beat.people ?? 0),
    STRANDED,
  )
  const chosen = options[Math.floor(chance() * options.length)]
  const beats = mixed.map((beat) => (crowds.includes(beat) ? { ...beat, behind: chosen[crowds.indexOf(beat)] } : beat))
  const body = [...BODY_TELLS, ...shuffle(BODY_TELLS)]
  const water = shuffle<Tell>(['hollow', 'mirror'])
  const pick = (mimic: Beat['mimic']): Tell =>
    mimic === 'body' ? (body.shift() ?? 'eyes') : mimic === 'water' ? (water.shift() ?? 'hollow') : (mimic ?? 'none')
  return beats.map((beat, i) => {
    const kind = beat.kind ?? 'walk'
    const hard = i / (beats.length - 1)
    const hurry = 1 + hard * 0.1
    const approach = beat.hint && beat.mimic ? 7.5 : 6.4 - hard * 0.8
    const startFor = (speed: number, seconds: number): number => Math.max(FARTHEST, SILL_Z - speed * seconds)
    const among = (tell: Tell): readonly Person[] =>
      beat.hint && tell !== 'none' ? UNHURRIED : tell === 'pin' ? OPEN_CHEST : PEOPLE
    const walker = (tell: Tell, delay: number, lane: number, cast: Cast = person(among(tell))): Plan => {
      const speed = Math.min(BRISK, gaits[cast].walk.speed * hurry * between(0.97, 1.03))
      return {
        cast,
        tell,
        delay,
        speed,
        start: Math.min(DARK_Z, startFor(speed, approach - START_TIME / 2)),
        lane,
        revealAt: tell === 'none' ? 0 : LUNGE_AT,
        running: false,
        pauseAt: 0,
        pause: 0,
        side: 0,
      }
    }
    const behind = (lead: Plan, follow: Plan, gap: number): Plan => {
      const far = startFor(follow.speed, arrival(lead) + gap - START_TIME / 2)
      const start = Math.max(DEEPEST, Math.min(lead.start - APART, far))
      const travel = arrival({ ...follow, start, delay: 0 })
      return { ...follow, start, delay: Math.max(lead.delay + NEXT_START, arrival(lead) + gap - travel) }
    }
    const hesitate = (plan: Plan): Plan => ({
      ...plan,
      pauseAt: plan.start + (SILL_Z - plan.start) * 0.45,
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
      side: 0,
    })
    const side = chance() < 0.5 ? -1 : 1
    const wait = between(0.1, 0.5)
    let visitors: Plan[] = []
    if (kind === 'walk') {
      const tells: Tell[] = Array.from({ length: beat.people ?? 0 }, () => 'none')
      if (beat.mimic) tells.splice(tells.length - (beat.behind ?? 0), 0, pick(beat.mimic))
      tells.forEach((tell, k) => {
        const spread = beat.wet ? 0.6 : 1
        const lane = tells.length === 1 ? between(-0.2, 0.2) : side * LANES[k] * spread
        const free = among(tell).filter((who) => !visitors.some((other) => other.cast === who))
        const plan = walker(tell, wait, lane, person(free))
        const stalls = beat.pause && k === tells.length - 1
        const near =
          k === 0 && !beat.hint && !beat.wet ? sideDoor(plan, seed, i, LUNGE_AT, gaits[plan.cast].walk.speed) : plan
        const ready = stalls ? hesitate(plan) : near
        visitors.push(k === 0 ? ready : behind(visitors[k - 1], ready, between(2.6, 3)))
      })
    }
    if (kind === 'ambush') {
      const speed = gaits.stalker.run.speed * 0.9
      visitors = [hunter(speed, Math.min(DARK_Z, startFor(speed, 2.4)), side * 0.2, 1.8)]
    }
    if (kind === 'chase') {
      const cast = person()
      const speed = gaits[cast].run.speed * (0.95 + hard * 0.15)
      const runner: Plan = {
        ...walker('none', wait, side * 0.45, cast),
        speed,
        start: Math.min(DARK_Z, startFor(speed, 3.2 - START_TIME / 2)),
        running: true,
      }
      const due = arrival(runner) + 1.8 - hard * 0.5
      const natural = gaits.stalker.run.speed
      const chase = Math.min(natural * 1.2, Math.max(natural * 0.8, (SILL_Z - DEEPEST) / (due - wait)))
      const from = Math.max(DEEPEST, SILL_Z - chase * (due - wait))
      visitors = [runner, hunter(chase, from, -side * 0.3, Math.max(0, due - (SILL_Z - from) / chase))]
    }
    const drawn = MOODS[Math.floor(chance() * MOODS.length)]
    const mood: Mood = i < OPENING.length ? 'calm' : kind === 'chase' ? 'alarm' : kind === 'ambush' ? 'blackout' : drawn
    return { floor: FIRST_FLOOR - i, mood, visitors, hint: beat.hint ?? '', puddle: beat.wet ?? false }
  })
}
