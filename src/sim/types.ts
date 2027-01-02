export type Person = 'nurse' | 'clerk' | 'elder' | 'guard' | 'hoodie' | 'courier' | 'lady' | 'worker'
export type Cast = Person | 'stalker'
export type Tell = 'none' | 'eyes' | 'pin' | 'neck' | 'hollow' | 'mirror' | 'stalker'
export type Phase =
  'title' | 'travel' | 'opening' | 'open' | 'closing' | 'shut' | 'caught' | 'dead' | 'exiting' | 'escaped'
export type Mood = 'calm' | 'cold' | 'alarm' | 'dark' | 'blackout'
export type Gait = 'walk' | 'run' | 'creep'
export type Side = 'left' | 'right'

export interface Stride {
  speed: number
  cycle: number
  steps?: readonly number[]
}
export type Gaits = Readonly<Record<Cast, Readonly<Record<Gait, Stride>>>>

export type Room = -1 | 0 | 1

export interface Plan {
  cast: Cast
  tell: Tell
  delay: number
  speed: number
  start: number
  lane: number
  revealAt: number
  running: boolean
  pauseAt: number
  pause: number
  side: Room
}

export interface Stop {
  floor: number
  mood: Mood
  visitors: Plan[]
  hint: string
  puddle: boolean
}

export interface Rescue {
  cast: Person
  floor: number
  stranded?: boolean
}

export type VisitorState = 'waiting' | 'walking' | 'boarding' | 'aboard' | 'barred' | 'unseen' | 'leaving' | 'gone'

export interface Visitor extends Plan {
  id: number
  x: number
  z: number
  lastX: number
  lastZ: number
  yaw: number
  lastYaw: number
  velocity: number
  gait: Gait
  age: number
  stride: number
  lastStride: number
  shown: number
  state: VisitorState
  since: number
  fromX: number
  fromZ: number
  along: number
  walked: number
  halted: boolean
  paused: number
  prying: boolean
  called: boolean
}

export interface Panel {
  swapped: boolean
  flick: number
  swaps: boolean
  used: boolean
  called: boolean
}

export interface Trick {
  index: number
  who: number
  swaps: boolean
  share: number
}

export interface World {
  tick: number
  seed: number
  phase: Phase
  clock: number
  gaits: Gaits
  stops: Stop[]
  index: number
  floor: number
  door: number
  lastDoor: number
  visitors: Visitor[]
  coming: Visitor[]
  saved: Rescue[]
  lost: Rescue[]
  barred: number
  retries: number
  streak: number
  best: number
  bonus: number
  total: number
  savable: number
  killer: Visitor | null
  idle: number
  nextId: number
  snag: number
  pries: readonly number[]
  panel: Panel
  tricks: readonly Trick[]
}

export type SimEvent =
  | { type: 'start' }
  | { type: 'push'; side: Side }
  | { type: 'flicker' }
  | { type: 'arrive'; stop: Stop }
  | { type: 'creak'; visitor: Visitor }
  | { type: 'appear'; visitor: Visitor }
  | { type: 'step'; visitor: Visitor }
  | { type: 'reveal'; visitor: Visitor }
  | { type: 'board'; visitor: Visitor }
  | { type: 'close' }
  | { type: 'snap'; visitor: Visitor }
  | { type: 'pry'; visitor: Visitor }
  | { type: 'heave'; strength: number }
  | { type: 'slam'; visitor: Visitor }
  | { type: 'shut'; monsters: number; people: number; stranded: number; bonus: number }
  | { type: 'pound'; visitor: Visitor }
  | { type: 'knock'; visitor: Visitor }
  | { type: 'leave' }
  | { type: 'halt' }
  | { type: 'thud'; close: boolean }
  | { type: 'drop' }
  | { type: 'resume' }
  | { type: 'caught'; visitor: Visitor }
  | { type: 'dead' }
  | { type: 'ground' }
  | { type: 'escaped' }
