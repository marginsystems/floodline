import type { Angle, Staging } from '../src/debug.ts'
import { SNAG, SNAG_AT, TRAVEL_TIME } from '../src/sim/descent.ts'
import type { Cast } from '../src/sim/types.ts'

export type Moment = 'caught' | 'changed' | 'halted' | 'travel'

export type Cue =
  | { do: 'stage'; staging: Staging }
  | { do: 'skip'; stop: number }
  | { do: 'finish'; saved: number }
  | { do: 'wait'; seconds: number }
  | { do: 'reach'; clock: number }
  | { do: 'until'; moment: Moment }
  | { do: 'listen' }
  | { do: 'press' }
  | { do: 'strike' }
  | { do: 'snag' }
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
const reach = (clock: number): Cue => ({ do: 'reach', clock })
const until = (moment: Moment): Cue => ({ do: 'until', moment })
const press = (at: number): { at: number; cue: Cue } => ({ at, cue: { do: 'press' } })
const strike = (at: number): { at: number; cue: Cue } => ({ at, cue: { do: 'strike' } })

const face = (cast: Cast, stop: number): Shot => ({
  name: cast,
  seconds: beats(0.5),
  bare: true,
  setup: [stage({ tell: 'none', cast, start: -7, z: -3.4, stop })],
  angle: { from: [0, 1.52, 1], to: [0, 1.52, 0.9], look: [0, 1.5, 0], fov: 34, follow: 'ride' },
})
const glass = (name: string, staging: Staging, height: number, count: number, after: number): Shot => ({
  name,
  seconds: beats(count),
  hit: true,
  bare: true,
  setup: [stage(staging), { do: 'press' }, { do: 'listen' }, until('halted'), wait(after)],
  angle: { from: [0.3, height, 0.62], to: [0.3, height, 0.52], look: [0.31, height, -0.2], fov: 40 },
})

export const SHOTS: readonly Shot[] = [
  {
    name: 'hook',
    seconds: beats(4),
    hit: true,
    bare: true,
    setup: [
      stage({ tell: 'eyes', cast: 'nurse', start: -7, z: -2.6, stop: 4 }),
      { do: 'press' },
      { do: 'listen' },
      until('halted'),
    ],
    angle: { from: [0.18, 1.5, 1], to: [0.24, 1.53, 0.8], look: [0.31, 1.48, -0.2], fov: 42 },
    caption: { text: "Don't let her in.", at: [0, 1.9] },
  },
  {
    name: 'ride',
    seconds: beats(4),
    setup: [skip(2), wait(1.1)],
    caption: { text: 'Fourteen floors down.', at: [0.15, 1.95] },
  },
  {
    name: 'crowd',
    seconds: beats(4),
    hit: true,
    bare: true,
    setup: [skip(10), wait(TRAVEL_TIME + 0.9)],
    cues: [strike(0.9)],
    angle: { from: [0.5, 0.95, -0.5], to: [0.42, 0.98, -0.8], look: [-0.05, 1.12, -6.5], fov: 34 },
    caption: { text: 'Some of them are still human.', at: [0.1, 2] },
  },
  {
    name: 'rescue',
    seconds: beats(4),
    setup: [stage({ tell: 'none', cast: 'courier', start: -6, z: -2.5, stop: 2 })],
    caption: { text: 'Wait, and they step inside.', at: [0.1, 2] },
  },
  {
    name: 'mirror',
    seconds: beats(4),
    hit: true,
    bare: true,
    setup: [stage({ tell: 'mirror', cast: 'guard', start: -7.4, z: -5, stop: 5 })],
    angle: { from: [0.35, 0.85, 0.3], to: [0.1, 0.75, -0.1], look: [0.05, -0.25, -3.1], fov: 42 },
    caption: { text: 'Check the reflection.', at: [0.1, 2] },
  },
  {
    name: 'neck',
    seconds: beats(4),
    setup: [stage({ tell: 'neck', cast: 'lady', start: -6.2, z: -3.5, stop: 6, mood: 'cold' })],
    cues: [press(1.2)],
    caption: { text: 'One button shuts the doors.', at: [0.1, 2] },
  },
  {
    name: 'ambush',
    seconds: beats(4),
    hit: true,
    setup: [stage({ tell: 'stalker', alone: true, running: true, start: -10.5, z: -8, stop: 12, mood: 'blackout' })],
    cues: [strike(0.3), press(1.45)],
  },
  glass(
    'stalker',
    { tell: 'stalker', alone: true, running: true, start: -10.5, z: -3, stop: 12, mood: 'blackout' },
    1.73,
    2,
    0,
  ),
  {
    name: 'chase',
    seconds: beats(2),
    hit: true,
    bare: true,
    setup: [stage({ tell: 'stalker', cast: 'hoodie', start: -8.5, z: -6.4, stop: 11, mood: 'alarm' })],
    angle: { from: [0.8, 0.45, -1.9], to: [0.75, 0.5, -1.5], look: [-0.05, 1.05, -6], fov: 52 },
  },
  {
    name: 'stuck',
    seconds: beats(2),
    hit: true,
    setup: [skip(5), { do: 'snag' }, reach(SNAG_AT - 0.03), { do: 'listen' }],
    caption: { text: 'Sometimes it gets stuck.', at: [0.2, 1.05] },
  },
  {
    name: 'drop',
    seconds: beats(2),
    hit: true,
    bare: true,
    setup: [skip(5), { do: 'snag' }, reach(SNAG_AT + SNAG.drop - 0.03), { do: 'listen' }],
    angle: { from: [0.25, 1.3, 1.05], to: [0.3, 1.27, 0.76], look: [0.31, 1.25, -0.2], fov: 44 },
  },
  face('lady', 8),
  glass('lady-glass', { tell: 'eyes', cast: 'lady', start: -7, z: -2.6, stop: 8 }, 1.5, 0.5, 0.2),
  face('guard', 7),
  glass('guard-glass', { tell: 'eyes', cast: 'guard', start: -7, z: -2.6, stop: 7 }, 1.58, 0.5, 0.2),
  face('elder', 9),
  glass('elder-glass', { tell: 'eyes', cast: 'elder', start: -7, z: -2.6, stop: 9 }, 1.56, 0.5, 0.2),
  {
    name: 'red',
    seconds: beats(0.5),
    bare: true,
    setup: [stage({ tell: 'mirror', cast: 'clerk', start: -7.4, z: -3.7, stop: 5, mood: 'dark' })],
    angle: { from: [0.1, 0.75, 0.2], to: [0.1, 0.7, 0], look: [0.05, -0.3, -3], fov: 40 },
  },
  {
    name: 'shut',
    seconds: beats(0.5),
    bare: true,
    setup: [
      stage({ tell: 'eyes', cast: 'clerk', start: -7, z: -2, stop: 10, mood: 'dark' }),
      until('changed'),
      { do: 'press' },
      wait(0.02),
    ],
    angle: { from: [0, 1.5, 0.95], to: [0, 1.5, 0.8], look: [0, 1.4, -1], fov: 55 },
  },
  {
    name: 'silence',
    seconds: 2.9,
    bare: true,
    fadeIn: 0.9,
    setup: [
      stage({ tell: 'pin', cast: 'lady', start: -8, z: -6.02, stop: 11, mood: 'blackout', pause: 9, lane: 0 }),
      wait(0.6),
    ],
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
