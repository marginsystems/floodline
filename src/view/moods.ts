import type { Mood } from '../sim/types.ts'
import type { Vec3 } from './field.ts'

interface MoodLook {
  tint: Vec3
  back: Vec3
  wall: Vec3
  lamps: [number, number, number, number]
  base: number
  fog: number
  fogColor: Vec3
  cabin: number
  idle: number
}

export const LOOKS: Readonly<Record<Mood | 'dawn', MoodLook>> = {
  calm: {
    tint: [1, 1, 1],
    back: [1, 1, 1],
    wall: [1, 1, 1],
    lamps: [1, 1, 1, 1],
    base: 1,
    fog: 0.03,
    fogColor: [0.035, 0.05, 0.07],
    cabin: 0.8,
    idle: 0.5,
  },
  cold: {
    tint: [0.62, 0.9, 1.6],
    back: [0.9, 1.05, 1.2],
    wall: [0.88, 0.97, 1.08],
    lamps: [0.85, 1, 0.8, 0.8],
    base: 1.15,
    fog: 0.04,
    fogColor: [0.03, 0.055, 0.085],
    cabin: 0.7,
    idle: 0.5,
  },
  alarm: {
    tint: [1.5, 0.32, 0.25],
    back: [1.2, 0.8, 0.8],
    wall: [1.05, 0.92, 0.88],
    lamps: [1, 1, 0.9, 0.7],
    base: 1,
    fog: 0.04,
    fogColor: [0.07, 0.03, 0.03],
    cabin: 0.7,
    idle: 0.6,
  },
  dark: {
    tint: [1.1, 1, 0.9],
    back: [0.85, 1, 1.25],
    wall: [1, 0.97, 0.92],
    lamps: [0.35, 0.7, 0.1, 0.1],
    base: 1.3,
    fog: 0.05,
    fogColor: [0.03, 0.04, 0.06],
    cabin: 0.6,
    idle: 0.5,
  },
  blackout: {
    tint: [1.3, 0.5, 0.35],
    back: [0.8, 0.95, 1.3],
    wall: [0.95, 0.97, 1.02],
    lamps: [0.12, 0.05, 0.3, 0.15],
    base: 1.5,
    fog: 0.05,
    fogColor: [0.03, 0.04, 0.065],
    cabin: 0.75,
    idle: 0,
  },
  dawn: {
    tint: [1, 1, 1],
    back: [1, 1, 1],
    wall: [1, 1, 1],
    lamps: [1, 1, 1, 1],
    base: 1,
    fog: 0.012,
    fogColor: [0.3, 0.26, 0.22],
    cabin: 1,
    idle: 1,
  },
}
