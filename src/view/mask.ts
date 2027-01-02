import type { Cast } from '../sim/types.ts'

export interface Bite {
  seed: number
  count: number
  upper: number
  lower: number
  wide: number
  blunt: boolean
  crooked: number
  uneven: number
  canine: number
  missing: number
}

interface Mask {
  eyes: readonly [left: number, right: number]
  glow: readonly [number, number, number] | null
  head: readonly [wide: number, tall: number, deep: number]
  gape: number
  drop: number
  skew: number
  bite: Bite | null
}

const needles: Bite = {
  seed: 1,
  count: 17,
  upper: 0.026,
  lower: 0.022,
  wide: 0.0017,
  blunt: false,
  crooked: 0.5,
  uneven: 0.6,
  canine: 0.3,
  missing: 0,
}
const human: Bite = {
  seed: 2,
  count: 13,
  upper: 0.0105,
  lower: 0.009,
  wide: 0.0029,
  blunt: true,
  crooked: 0.1,
  uneven: 0.15,
  canine: 0.15,
  missing: 0,
}

export const GLOW_FRONT = 0.016

export const MASKS: Readonly<Record<Cast, Mask>> = {
  nurse: {
    eyes: [0.8, 0.8],
    glow: [1, 0.12, 0.05],
    head: [1.06, 1, 1],
    gape: 0.1,
    drop: 0.004,
    skew: 0,
    bite: { ...needles, seed: 3, count: 13, upper: 0.019, lower: 0.016, wide: 0.0025, canine: 0.5 },
  },
  clerk: {
    eyes: [0, 0],
    glow: null,
    head: [0.9, 1.14, 1],
    gape: 0.2,
    drop: 0.014,
    skew: 0,
    bite: { ...human, seed: 4, count: 15, upper: 0.0135, lower: 0.012, wide: 0.0026, crooked: 0.3, uneven: 0.4 },
  },
  elder: {
    eyes: [0, 1],
    glow: [1, 0.55, 0.12],
    head: [0.94, 1.04, 1],
    gape: 0.1,
    drop: 0.01,
    skew: 0.16,
    bite: { ...human, seed: 5, count: 11, upper: 0.017, lower: 0.015, missing: 0.35, crooked: 0.5, uneven: 0.5 },
  },
  guard: {
    eyes: [1, 1],
    glow: [1, 0.3, 0.04],
    head: [1.08, 0.98, 1.04],
    gape: 0.08,
    drop: 0.004,
    skew: 0,
    bite: { ...needles, seed: 6, count: 11, upper: 0.015, lower: 0.014, wide: 0.0036, uneven: 0.5 },
  },
  hoodie: {
    eyes: [0.7, 0.7],
    glow: [0.7, 0.9, 1],
    head: [1, 1.08, 1],
    gape: 0.22,
    drop: 0.018,
    skew: 0,
    bite: { ...needles, seed: 7, count: 17, upper: 0.026, lower: 0.022, wide: 0.0016, crooked: 0.3 },
  },
  courier: {
    eyes: [0, 1.2],
    glow: [1, 0.08, 0.03],
    head: [1.03, 1, 1],
    gape: 0.14,
    drop: 0.01,
    skew: -0.14,
    bite: { ...needles, seed: 8, count: 9, upper: 0.021, lower: 0.019, wide: 0.0042, canine: 0.35, crooked: 0.25 },
  },
  lady: {
    eyes: [0.45, 0.45],
    glow: [1, 1, 0.95],
    head: [0.93, 1.06, 1],
    gape: 0.08,
    drop: 0.004,
    skew: 0,
    bite: { ...human, seed: 9, count: 17, upper: 0.0115, lower: 0.01, wide: 0.0021, uneven: 0.05, crooked: 0.03 },
  },
  worker: {
    eyes: [0.9, 0.9],
    glow: [1, 0.85, 0.4],
    head: [1.05, 1.02, 1],
    gape: 0.18,
    drop: 0.012,
    skew: 0,
    bite: null,
  },
  stalker: {
    eyes: [1, 1],
    glow: null,
    head: [1, 1, 1],
    gape: 0.06,
    drop: 0.006,
    skew: 0,
    bite: { ...needles, seed: 11, count: 13, upper: 0.02, lower: 0.017, wide: 0.0024, canine: 0.5, crooked: 0.25 },
  },
}
