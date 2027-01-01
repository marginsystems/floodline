export type Person = 'nurse' | 'clerk' | 'granny' | 'guard' | 'coat' | 'worker'
export type Cast = Person | 'stalker'
export type Tell = 'none' | 'twist' | 'neck' | 'stretch' | 'mirror' | 'hollow' | 'eyes' | 'stalker'
export type Phase = 'title' | 'travel' | 'opening' | 'open' | 'closing' | 'shut' | 'caught' | 'dead' | 'escaped'
export type Mood = 'calm' | 'cold' | 'alarm' | 'dark'

export interface Plan {
  cast: Cast
  tell: Tell
  delay: number
  speed: number
  lane: number
  revealAt: number
  running: boolean
}

export interface Stop {
  floor: number
  mood: Mood
  visitors: Plan[]
  hint: string
}

export interface Visitor extends Plan {
  id: number
  x: number
  z: number
  lastX: number
  lastZ: number
  age: number
  stride: number
  shown: number
  state: 'waiting' | 'walking' | 'boarding' | 'aboard' | 'barred' | 'unseen'
  since: number
}

export interface World {
  tick: number
  seed: number
  phase: Phase
  clock: number
  stops: Stop[]
  index: number
  floor: number
  door: number
  lastDoor: number
  visitors: Visitor[]
  saved: Person[]
  lost: Person[]
  barred: number
  retries: number
  total: number
  killer: Visitor | null
  idle: number
  nextId: number
}

export type SimEvent =
  | { type: 'start' }
  | { type: 'arrive'; stop: Stop }
  | { type: 'appear'; visitor: Visitor }
  | { type: 'step'; visitor: Visitor }
  | { type: 'reveal'; visitor: Visitor }
  | { type: 'board'; visitor: Visitor }
  | { type: 'close' }
  | { type: 'shut'; monsters: number; people: number }
  | { type: 'pound'; visitor: Visitor }
  | { type: 'leave' }
  | { type: 'caught'; visitor: Visitor }
  | { type: 'dead' }
  | { type: 'escaped' }
