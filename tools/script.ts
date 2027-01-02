import type { Staging } from '../src/debug.ts'
import { TRAVEL_TIME } from '../src/sim/descent.ts'

export type Cue =
  | { do: 'stage'; staging: Staging }
  | { do: 'skip'; stop: number }
  | { do: 'finish'; saved: number }
  | { do: 'wait'; seconds: number }
  | { do: 'press' }
  | { do: 'strike' }
  | { do: 'auto'; on: boolean }

export interface Shot {
  name: string
  seconds: number
  setup: Cue[]
  cues?: { at: number; cue: Cue }[]
  caption?: { text: string; at: [number, number] }
  dawn?: boolean
  fadeIn?: number
  fadeOut?: number
  gain?: number
  hit?: boolean
}

const stage = (staging: Staging): Cue => ({ do: 'stage', staging: { mood: 'calm', played: true, ...staging } })
const skip = (stop: number): Cue => ({ do: 'skip', stop })
const wait = (seconds: number): Cue => ({ do: 'wait', seconds })
const press = (at: number): { at: number; cue: Cue } => ({ at, cue: { do: 'press' } })
const strike = (at: number): { at: number; cue: Cue } => ({ at, cue: { do: 'strike' } })

export const SHOTS: readonly Shot[] = [
  {
    name: 'hook',
    seconds: 3.4,
    hit: true,
    setup: [stage({ tell: 'eyes', cast: 'nurse', start: -7.4, z: -4.6, stop: 1 })],
    cues: [press(1.6)],
    caption: { text: 'Would you let her in?', at: [0, 1.4] },
  },
  {
    name: 'ride',
    seconds: 4,
    setup: [skip(2), wait(0.5)],
    caption: { text: 'Ride down, floor by floor.', at: [0.2, 3] },
  },
  {
    name: 'rescue',
    seconds: 2.8,
    setup: [stage({ tell: 'none', cast: 'courier', start: -6, z: -3.2, stop: 3 })],
    caption: { text: 'Wait, and they step inside.', at: [0.1, 2.6] },
  },
  {
    name: 'doubt',
    seconds: 2,
    setup: [stage({ tell: 'none', cast: 'elder', start: -5.4, z: -3.7, stop: 4, mood: 'cold', pause: 1.6 })],
  },
  {
    name: 'mirror',
    seconds: 2.8,
    setup: [stage({ tell: 'mirror', cast: 'guard', start: -7.4, z: -4.8, stop: 5 })],
    cues: [press(2.1)],
    caption: { text: 'Look at the reflection.', at: [0.1, 2.3] },
  },
  {
    name: 'neck',
    seconds: 2.2,
    hit: true,
    setup: [stage({ tell: 'neck', cast: 'lady', start: -6.2, z: -3.5, stop: 6, mood: 'cold' })],
    cues: [press(1.2)],
  },
  {
    name: 'group',
    seconds: 4.8,
    hit: true,
    setup: [skip(10), wait(TRAVEL_TIME + 5)],
    cues: [press(2.9)],
    caption: { text: 'Who is still human?', at: [0.1, 2.6] },
  },
  {
    name: 'caught',
    seconds: 1.3,
    hit: true,
    setup: [stage({ tell: 'pin', cast: 'lady', start: -6, z: -0.5, stop: 11, mood: 'dark' })],
    gain: 0.8,
  },
  {
    name: 'ambush',
    seconds: 2.4,
    hit: true,
    setup: [stage({ tell: 'stalker', alone: true, running: true, start: -10.5, z: -8, stop: 12, mood: 'blackout' })],
    cues: [strike(0.3), press(1.6)],
    caption: { text: 'One button shuts the doors.', at: [0.1, 2.2] },
  },
  {
    name: 'chase',
    seconds: 3.4,
    hit: true,
    setup: [
      stage({ tell: 'stalker', cast: 'hoodie', start: -8.5, z: -6.6, stop: 13, mood: 'alarm' }),
      { do: 'auto', on: true },
    ],
  },
  {
    name: 'exit',
    seconds: 2.4,
    fadeIn: 0.4,
    dawn: true,
    setup: [{ do: 'finish', saved: 99 }, wait(TRAVEL_TIME + 3.8)],
  },
  {
    name: 'tally',
    seconds: 3,
    fadeOut: 0.4,
    setup: [{ do: 'finish', saved: 99 }, wait(TRAVEL_TIME + 6.2)],
    cues: [press(0)],
  },
]
