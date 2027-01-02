import type { Angle, Staging } from '../src/debug.ts'
import { LANDED, PRY } from '../src/sim/assail.ts'
import { TRAVEL_TIME } from '../src/sim/descent.ts'
import type { Cast, Side } from '../src/sim/types.ts'
import { HELD_TIME } from '../src/sim/world.ts'

export type Moment = 'caught' | 'changed' | 'halted' | 'travel'

export type Cue =
  | { do: 'stage'; staging: Staging }
  | { do: 'skip'; stop: number }
  | { do: 'finish'; saved: number }
  | { do: 'wait'; seconds: number }
  | { do: 'until'; moment: Moment }
  | { do: 'listen' }
  | { do: 'press'; side?: Side }
  | { do: 'strike' }
  | { do: 'auto'; on: boolean }

interface Words {
  text: string
  at: [number, number]
}

export interface Shot {
  name: string
  seconds: number
  setup: Cue[]
  cues?: { at: number; cue: Cue }[]
  caption?: Words
  voice?: Words
  angle?: Omit<Angle, 'seconds'>
  bare?: boolean
  title?: boolean
  dim?: number
  fadeIn?: number
  fadeOut?: number
  gain?: number
  hit?: boolean
}

const BEAT = 60 / 110.05
const beats = (count: number): number => count * BEAT
const stage = (staging: Staging): Cue => ({ do: 'stage', staging: { mood: 'calm', played: true, ...staging } })
const skip = (stop: number): Cue => ({ do: 'skip', stop })
const wait = (seconds: number): Cue => ({ do: 'wait', seconds })
const until = (moment: Moment): Cue => ({ do: 'until', moment })
const press = (at: number): { at: number; cue: Cue } => ({ at, cue: { do: 'press' } })
const strike = (at: number): { at: number; cue: Cue } => ({ at, cue: { do: 'strike' } })

const WRONG_PRESS = beats(7) - 0.27
const SWAPPER: Staging = { tell: 'neck', cast: 'guard', start: -8, z: -7.8, stop: 7, swap: true }

const face = (cast: Cast, stop: number): Shot => ({
  name: cast,
  seconds: beats(0.5),
  bare: true,
  setup: [stage({ tell: 'none', cast, start: -7, z: -3.4, stop })],
  angle: { from: [0, 1.52, 1], to: [0, 1.52, 0.9], look: [0, 1.5, 0], fov: 34, follow: 'ride' },
})
const lunge = (cast: Cast, stop: number, height: number): Shot => ({
  name: `${cast}-lunge`,
  seconds: beats(0.5),
  hit: true,
  bare: true,
  setup: [
    stage({ tell: 'neck', cast, start: -7, z: -2.6, stop }),
    { do: 'press' },
    { do: 'listen' },
    wait(LANDED - 0.01),
  ],
  angle: { from: [0, height, 1.1], to: [0, height, 1], look: [0, height - 0.06, -0.4], fov: 40 },
})

export const SHOTS: readonly Shot[] = [
  {
    name: 'hook',
    seconds: beats(4),
    bare: true,
    setup: [stage({ tell: 'neck', cast: 'nurse', start: -7, z: -4.6, stop: 4 })],
    cues: [press(beats(1) - 0.17)],
    angle: { from: [0.06, 1.52, 1.05], to: [0.1, 1.53, 0.8], look: [0.08, 1.46, -1.2], fov: 46 },
    caption: { text: "She's closer than you think.", at: [0, 1.95] },
  },
  {
    name: 'crowd',
    seconds: beats(4),
    hit: true,
    bare: true,
    setup: [skip(10), wait(TRAVEL_TIME + 0.9)],
    cues: [strike(0.9)],
    angle: { from: [0.5, 0.95, -0.5], to: [0.42, 0.98, -0.8], look: [-0.05, 1.12, -6.5], fov: 34 },
    caption: { text: 'They come out of the rooms.', at: [0.1, 2] },
  },
  {
    name: 'rescue',
    seconds: beats(4),
    hit: true,
    bare: true,
    setup: [stage({ tell: 'none', cast: 'courier', start: -6.6, z: -4.1, stop: 2 })],
    angle: { from: [0.34, 1.22, 0.75], to: [0.26, 1.24, 0.6], look: [0, 1.08, -2.4], fov: 34 },
    caption: { text: 'Some of them are still human.', at: [0.1, 2] },
  },
  {
    name: 'neck',
    seconds: beats(4),
    hit: true,
    setup: [stage({ tell: 'neck', cast: 'lady', start: -6.2, z: -3.9, stop: 6, mood: 'cold' })],
    cues: [press(beats(2) - 0.17)],
    caption: { text: 'One button shuts the doors.', at: [0.1, 2] },
  },
  {
    name: 'mirror',
    seconds: beats(4),
    hit: true,
    bare: true,
    setup: [stage({ tell: 'mirror', cast: 'elder', start: -7.4, z: -4.6, stop: 5 })],
    angle: { from: [0.35, 0.85, 0.3], to: [0.1, 0.75, -0.1], look: [0.05, -0.25, -3.1], fov: 42 },
    caption: { text: 'Look before you press.', at: [0.1, 2] },
  },
  {
    name: 'ambush',
    seconds: beats(4),
    hit: true,
    setup: [stage({ tell: 'stalker', alone: true, start: -10.5, z: -8, stop: 12, mood: 'blackout' })],
    cues: [strike(0.3), press(beats(2) - 0.17)],
  },
  {
    name: 'stalker',
    seconds: beats(1),
    hit: true,
    bare: true,
    setup: [
      stage({ tell: 'stalker', alone: true, start: -10.5, z: -5, stop: 12, mood: 'blackout' }),
      { do: 'press' },
      { do: 'listen' },
      wait(HELD_TIME + 0.08),
    ],
    angle: { from: [0.3, 1.73, 0.62], to: [0.3, 1.73, 0.55], look: [0.31, 1.73, -0.2], fov: 40 },
  },
  {
    name: 'swap',
    seconds: beats(7),
    hit: true,
    bare: true,
    setup: [stage(SWAPPER)],
    cues: [{ at: WRONG_PRESS, cue: { do: 'press', side: 'right' } }],
    angle: { from: [0.3, 1.5, 1.45], to: [0.4, 1.38, 1.15], look: [0.5, 1.22, -0.6], fov: 46 },
    caption: { text: 'One of them switches the buttons.', at: [0.5, 2.9] },
  },
  {
    name: 'fooled',
    seconds: beats(1),
    hit: true,
    bare: true,
    setup: [
      stage(SWAPPER),
      wait(WRONG_PRESS),
      { do: 'press', side: 'right' },
      { do: 'listen' },
      until('caught'),
      wait(0.1),
    ],
  },
  face('worker', 7),
  lunge('worker', 7, 1.56),
  face('elder', 9),
  lunge('elder', 9, 1.56),
  face('clerk', 10),
  lunge('clerk', 10, 1.58),
  {
    name: 'bend',
    seconds: beats(2),
    hit: true,
    bare: true,
    setup: [
      stage({ tell: 'stalker', alone: true, start: -10.5, z: -5, stop: 12, mood: 'dark', pry: true }),
      { do: 'press' },
      { do: 'listen' },
      wait(HELD_TIME + PRY.from + 1.14),
    ],
    angle: { from: [0.1, 1.55, 1.15], to: [0.05, 1.53, 1], look: [0.02, 1.5, -0.4], fov: 46 },
  },
  {
    name: 'rush',
    seconds: beats(2),
    hit: true,
    bare: true,
    setup: [stage({ tell: 'eyes', cast: 'hoodie', start: -7, z: -4.4, stop: 8, mood: 'alarm' })],
    cues: [press(beats(1) - 0.17)],
    angle: { from: [0.06, 1.5, 0.9], to: [0.08, 1.52, 0.75], look: [0.06, 1.46, -1.2], fov: 46 },
  },
  {
    name: 'silence',
    seconds: 2.9,
    bare: true,
    fadeIn: 0.9,
    setup: [
      stage({ tell: 'pin', cast: 'lady', start: -6.3, z: -4.32, stop: 11, mood: 'blackout', pause: 9, lane: 0 }),
      wait(0.6),
    ],
    cues: [strike(1.9)],
    voice: { text: 'Please... let me in.', at: [0.9, 2.9] },
  },
  {
    name: 'caught',
    seconds: 1.5,
    hit: true,
    bare: true,
    setup: [
      stage({ tell: 'pin', cast: 'lady', start: -6, z: -0.9, stop: 11, mood: 'blackout' }),
      until('changed'),
      { do: 'listen' },
      until('caught'),
    ],
  },
  {
    name: 'title',
    seconds: 3.6,
    hit: true,
    bare: true,
    title: true,
    dim: 0.58,
    fadeIn: 0.15,
    fadeOut: 0.5,
    setup: [
      stage({ tell: 'eyes', cast: 'nurse', start: -7, z: -2.6, stop: 1 }),
      { do: 'press' },
      until('travel'),
      wait(0.15),
    ],
    angle: { from: [0.1, 1.48, 1.35], to: [0.1, 1.47, 1.2], look: [0.08, 1.4, -1], fov: 50 },
  },
]
