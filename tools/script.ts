import type { Angle, Staging } from '../src/debug.ts'

export type Cue =
  | { do: 'stage'; staging: Staging }
  | { do: 'skip'; index: number }
  | { do: 'finish'; saved: number }
  | { do: 'angle'; angle: Angle | null }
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
  title?: number
  fadeIn?: number
  fadeOut?: number
  gain?: number
  hit?: boolean
}

const stage = (staging: Staging): Cue => ({ do: 'stage', staging: { mood: 'calm', ...staging } })
const angle = (angle: Angle): Cue => ({ do: 'angle', angle })
const wait = (seconds: number): Cue => ({ do: 'wait', seconds })
const press = (at: number): { at: number; cue: Cue } => ({ at, cue: { do: 'press' } })

const push = (seconds: number, from = 1.5, to = 1.0, fov = 46): Cue =>
  angle({ from: [0, 1.3, from], to: [0, 1.3, to], look: [0, 1.15, -6], fov, seconds })

export const SHOTS: readonly Shot[] = [
  {
    name: 'open',
    seconds: 5,
    fadeIn: 0.5,
    setup: [
      stage({ tell: 'none', cast: 'clerk', z: 0, start: -6.8, stop: 0, closed: true }),
      wait(1.3),
      push(5, 1.3, 0.95, 42),
    ],
    caption: { text: 'Let the living in.', at: [2.2, 4.8] },
  },
  {
    name: 'elder',
    seconds: 2.4,
    setup: [
      stage({ tell: 'none', cast: 'elder', z: -5.6, stop: 5 }),
      angle({
        from: [0.75, 0.75, 2.3],
        to: [0.45, 0.95, 2.0],
        look: [0, 1.0, 0],
        fov: 50,
        seconds: 2.4,
        follow: 'ride',
      }),
    ],
  },
  {
    name: 'hoodie',
    seconds: 2,
    setup: [
      stage({ tell: 'none', cast: 'hoodie', z: -5.6, stop: 7, mood: 'cold' }),
      angle({
        from: [-0.7, 1.35, 2.2],
        to: [-0.5, 1.25, 1.9],
        look: [0, 1.15, 0],
        fov: 48,
        seconds: 2,
        follow: 'ride',
      }),
    ],
  },
  {
    name: 'courier',
    seconds: 2,
    setup: [
      stage({ tell: 'none', cast: 'courier', z: -5.6, stop: 9 }),
      angle({
        from: [0.5, 0.35, -0.5],
        to: [0.45, 0.45, -0.3],
        look: [0, 1.0, 0],
        fov: 46,
        seconds: 2,
        follow: 'look',
      }),
    ],
  },
  {
    name: 'twist',
    seconds: 4,
    hit: true,
    setup: [stage({ tell: 'twist', cast: 'nurse', z: -5.4, revealAt: -4.4, stop: 1 }), push(4, 1.1, 0.95, 42)],
    cues: [press(2.1)],
    caption: { text: 'Shut out everything else.', at: [0.8, 3.8] },
  },
  {
    name: 'neck',
    seconds: 2.6,
    hit: true,
    setup: [
      stage({ tell: 'neck', cast: 'lady', z: -5.2, revealAt: -4.5, stop: 3, mood: 'cold' }),
      angle({ from: [0.25, 1.5, 1.7], to: [0.1, 1.5, 1.25], look: [0, 1.4, 0], fov: 42, seconds: 2.6, follow: 'ride' }),
    ],
  },
  {
    name: 'mirror',
    seconds: 3.2,
    setup: [
      stage({ tell: 'mirror', cast: 'guard', z: -5.4, stop: 6 }),
      angle({ from: [0, 1.25, 1.05], to: [0, 1.2, 0.9], look: [0, 0.55, -5], fov: 44, seconds: 3.2 }),
    ],
    caption: { text: 'Watch the water.', at: [0.4, 3] },
  },
  {
    name: 'stretch',
    seconds: 2.8,
    hit: true,
    setup: [
      stage({ tell: 'stretch', cast: 'worker', z: -4.9, revealAt: -4.6, stop: 11, mood: 'dark' }),
      push(2.8, 1.05, 0.95, 46),
    ],
    cues: [press(1.9)],
  },
  {
    name: 'chase',
    seconds: 4.2,
    hit: true,
    setup: [stage({ tell: 'stalker', z: -6.5 }), { do: 'auto', on: true }, push(4.2, 1.05, 1.0, 44)],
  },
  {
    name: 'caught',
    seconds: 1.8,
    hit: true,
    setup: [stage({ tell: 'eyes', cast: 'guard', z: -0.7, stop: 13, mood: 'dark' })],
    fadeOut: 0.25,
    gain: 0.8,
  },
  {
    name: 'exit',
    seconds: 8,
    fadeIn: 0.7,
    fadeOut: 0.8,
    setup: [
      { do: 'finish', saved: 12 },
      wait(4.6),
      angle({ from: [-1.4, 1.7, -0.4], to: [-1.1, 1.8, -1.0], look: [0.5, 1.1, -9], fov: 55, seconds: 8 }),
    ],
    title: 4.2,
  },
]
