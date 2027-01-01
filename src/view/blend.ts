import { approach } from '../math.ts'

export interface Blend<K extends string> {
  weights: Map<K, number>
  toward(goal: K, rate: number, dt: number): void
  snap(goal: K): void
}

export function createBlend<K extends string>(names: readonly K[], first: K): Blend<K> {
  const weights = new Map<K, number>(names.map((name) => [name, name === first ? 1 : 0]))
  return {
    weights,
    toward(goal, rate, dt) {
      let total = 0
      for (const [name, w] of weights) {
        let next = approach(w, name === goal ? 1 : 0, rate, dt)
        if (next < 0.002) next = 0
        weights.set(name, next)
        total += next
      }
      if (total <= 0) {
        weights.set(goal, 1)
        return
      }
      for (const [name, w] of weights) weights.set(name, w / total)
    },
    snap(goal) {
      for (const name of weights.keys()) weights.set(name, name === goal ? 1 : 0)
    },
  }
}
