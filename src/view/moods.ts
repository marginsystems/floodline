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
    tint: [1, 1, 0.98],
    back: [1.05, 0.95, 0.82],
    wall: [1, 1, 1],
    lamps: [1.1, 1.15, 0, 0],
    base: 0.6,
    fog: 0.02,
    fogColor: [0.02, 0.02, 0.02],
    cabin: 0.8,
    idle: 0.5,
  },
  cold: {
    tint: [0.8, 0.95, 1.12],
    back: [0.95, 0.95, 0.9],
    wall: [0.9, 0.97, 1.02],
    lamps: [0.9, 1.1, 0, 0],
    base: 0.65,
    fog: 0.025,
    fogColor: [0.016, 0.019, 0.021],
    cabin: 0.7,
    idle: 0.5,
  },
  alarm: {
    tint: [1.6, 0.3, 0.2],
    back: [1.2, 0.7, 0.6],
    wall: [1.05, 0.92, 0.88],
    lamps: [1, 1.1, 0, 0],
    base: 0.6,
    fog: 0.03,
    fogColor: [0.045, 0.012, 0.01],
    cabin: 0.7,
    idle: 0.6,
  },
  dark: {
    tint: [1.15, 1, 0.84],
    back: [1, 0.92, 0.8],
    wall: [1, 0.97, 0.92],
    lamps: [0.12, 0.85, 0, 0],
    base: 0.6,
    fog: 0.03,
    fogColor: [0.016, 0.017, 0.018],
    cabin: 0.6,
    idle: 0.5,
  },
  blackout: {
    tint: [1.3, 0.55, 0.4],
    back: [0.9, 0.9, 0.9],
    wall: [0.95, 0.97, 1],
    lamps: [0.1, 0.06, 0, 0],
    base: 0.55,
    fog: 0.03,
    fogColor: [0.014, 0.015, 0.017],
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
