import { clamp, hash, mix, smooth } from '../math.ts'

type Point = readonly [x: number, y: number]
type Bone = readonly [from: Point, to: Point, near: number, far: number]

export const PRINT_WIDE = 0.15
export const PRINT_TALL = 0.19
export const PRINT_BASE = 0.68

const BONES: readonly Bone[] = [
  [[-0.026, 0.028], [-0.041, 0.083], 0.0092, 0.0072],
  [[-0.009, 0.034], [-0.013, 0.102], 0.0095, 0.0075],
  [[0.009, 0.033], [0.014, 0.096], 0.0094, 0.0073],
  [[0.026, 0.024], [0.039, 0.073], 0.0085, 0.0064],
  [[0.03, -0.022], [0.062, 0.022], 0.0135, 0.0082],
  [[-0.02, 0.014], [0.02, 0.016], 0.019, 0.019],
  [[-0.021, -0.022], [-0.016, 0.01], 0.0165, 0.017],
  [[0.019, -0.024], [0.016, 0.008], 0.0185, 0.016],
]
const PADS: readonly Point[] = [
  [-0.04, 0.08],
  [-0.013, 0.099],
  [0.014, 0.093],
  [0.038, 0.071],
  [0.06, 0.02],
]
const JOINTS = [0.36, 0.7]

function noise(x: number, y: number, seed: number): number {
  const i = Math.floor(x)
  const j = Math.floor(y)
  const u = smooth(0, 1, x - i)
  const v = smooth(0, 1, y - j)
  const row0 = j * 57
  const row1 = row0 + 57
  return mix(
    mix(hash(i + row0, seed), hash(i + 1 + row0, seed), u),
    mix(hash(i + row1, seed), hash(i + 1 + row1, seed), u),
    v,
  )
}

export function pressure(x: number, y: number, seed: number): number {
  let depth = -1
  let crease = 0
  for (let i = 0; i < BONES.length; i++) {
    const bone = BONES[i]
    const ax = bone[0][0]
    const ay = bone[0][1]
    const dx = bone[1][0] - ax
    const dy = bone[1][1] - ay
    const along = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))
    const inside = mix(bone[2], bone[3], along) - Math.hypot(x - ax - dx * along, y - ay - dy * along)
    if (inside <= depth) continue
    depth = inside
    if (i < 4) {
      const c0 = 1 - clamp(Math.abs(along - JOINTS[0]) / 0.07)
      const c1 = 1 - clamp(Math.abs(along - JOINTS[1]) / 0.07)
      crease = c0 > c1 ? c0 : c1
    } else {
      crease = 0
    }
  }
  const ragged = (noise(x * 420, y * 420, seed) - 0.5) * 0.0035
  const cover = smooth(0, 0.0022, depth + ragged)
  if (cover <= 0) return 0
  const rim = 1 - clamp(Math.abs(depth - 0.0028) / 0.003)
  const blotch = noise(x * 95, y * 95, seed + 1) * 0.65 + noise(x * 260, y * 260, seed + 2) * 0.35
  const palm = 1 - clamp(Math.hypot(x / 0.019, (y - 0.002) / 0.017))
  let pad = -Infinity
  for (let i = 0; i < PADS.length; i++) {
    const p = PADS[i]
    const value = 1 - clamp(Math.hypot(x - p[0], y - p[1]) / 0.012)
    if (value > pad) pad = value
  }
  const wet = 0.34 + blotch * 0.55 + rim * 0.22 + pad * 0.3 - palm * 0.75 - crease * 0.3
  const dry = smooth(0.2, 0.42, wet + (noise(x * 900, y * 900, seed + 3) - 0.5) * 0.25)
  return clamp(cover * dry * mix(0.28, 1, clamp(wet)))
}

export function printPixels(density: number, seed: number): ImageData {
  const width = Math.round(PRINT_WIDE * density)
  const height = Math.round(PRINT_TALL * density)
  const image = new ImageData(width, height)
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const x = ((i + 0.5) / width - 0.5) * PRINT_WIDE
      const y = (PRINT_BASE - (j + 0.5) / height) * PRINT_TALL
      const at = (j * width + i) * 4
      image.data[at] = Math.round(255 * pressure(x, y, seed))
      image.data[at + 3] = 255
    }
  return image
}
