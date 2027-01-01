export const clamp = (x: number, low = 0, high = 1): number => Math.min(high, Math.max(low, x))

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t

export function smooth(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

export const approach = (from: number, to: number, rate: number, dt: number): number =>
  from + (to - from) * (1 - Math.exp(-rate * dt))

export function hash(t: number, seed = 0): number {
  const v = Math.sin(Math.floor(t) * 12.9898 + seed * 78.233 + 13.1) * 43758.5453
  return v - Math.floor(v)
}

export function wobble(t: number, seed = 0): number {
  const i = Math.floor(t)
  return mix(hash(i, seed), hash(i + 1, seed), smooth(0, 1, t - i)) * 2 - 1
}
