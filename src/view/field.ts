export type Vec3 = [number, number, number]

export interface Grid {
  origin: Vec3
  spacing: Vec3
  counts: Vec3
}

interface Sky {
  file: string
  yaw: number
  intensity: number
}

export interface BakeInfo {
  range: { base: number; hall: number }
  power: number
  grid: Grid
  floor: { min: [number, number]; max: [number, number]; tile: number }
  lamps: Vec3[]
  exposure: number
  samples: number
  resolution: number
  triangles: number
  hash: string
  sky: Sky | null
  exit: number
}

type Cube = Float32Array

export interface Field {
  grid: Grid
  base: Float32Array
  hall: Float32Array
}

const STRIDE = 18

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function num(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw Error(`bake.json: ${name} is not a number`)
  return value
}

function list(value: unknown, length: number, name: string): number[] {
  if (!Array.isArray(value) || value.length !== length) throw Error(`bake.json: ${name} needs ${length} numbers`)
  return value.map((item: unknown) => num(item, name))
}

function vec3(value: unknown, name: string): Vec3 {
  const [x, y, z] = list(value, 3, name)
  return [x, y, z]
}

function vec2(value: unknown, name: string): [number, number] {
  const [x, y] = list(value, 2, name)
  return [x, y]
}

function record(value: unknown, name: string): Record<string, unknown> {
  if (!isRecord(value)) throw Error(`bake.json: ${name} is missing`)
  return value
}

function readSky(value: unknown): Sky | null {
  if (!isRecord(value) || typeof value.file !== 'string') return null
  return { file: value.file, yaw: num(value.yaw, 'sky.yaw'), intensity: num(value.intensity, 'sky.intensity') }
}

export function readBakeInfo(value: unknown): BakeInfo {
  const info = record(value, 'root')
  const range = record(info.range, 'range')
  const grid = record(info.grid, 'grid')
  const floor = record(info.floor, 'floor')
  if (!Array.isArray(info.lamps)) throw Error('bake.json: lamps is missing')
  return {
    range: { base: num(range.base, 'range.base'), hall: num(range.hall, 'range.hall') },
    power: num(info.power, 'power'),
    grid: {
      origin: vec3(grid.origin, 'origin'),
      spacing: vec3(grid.spacing, 'spacing'),
      counts: vec3(grid.counts, 'counts'),
    },
    floor: { min: vec2(floor.min, 'min'), max: vec2(floor.max, 'max'), tile: num(floor.tile, 'tile') },
    lamps: info.lamps.map((lamp: unknown) => vec3(lamp, 'lamp')),
    exposure: num(info.exposure, 'exposure'),
    samples: num(info.samples, 'samples'),
    resolution: num(info.resolution, 'resolution'),
    triangles: num(info.triangles, 'triangles'),
    hash: typeof info.hash === 'string' ? info.hash : '',
    sky: readSky(info.sky),
    exit: typeof info.exit === 'number' ? info.exit : -15,
  }
}

export function decodeField(bytes: Uint8Array, info: BakeInfo): Field {
  const [nx, ny, nz] = info.grid.counts
  const size = nx * ny * nz * STRIDE
  if (bytes.length !== size * 2) throw Error(`field.bin has ${bytes.length} bytes, expected ${size * 2}`)
  const decode = (offset: number, range: number): Float32Array => {
    const table = Float32Array.from({ length: 256 }, (_, code) => (code / 255) ** info.power * range)
    return Float32Array.from(bytes.subarray(offset, offset + size), (code) => table[code])
  }
  return { grid: info.grid, base: decode(0, info.range.base), hall: decode(size, info.range.hall) }
}

export function emptyCube(): Cube {
  return new Float32Array(STRIDE)
}

export function sampleField(grid: Grid, values: Float32Array, at: Vec3, out: Cube): Cube {
  out.fill(0)
  const cell = [0, 0, 0]
  const mix = [0, 0, 0]
  for (let axis = 0; axis < 3; axis++) {
    const last = grid.counts[axis] - 1
    const t = Math.min(last, Math.max(0, (at[axis] - grid.origin[axis]) / grid.spacing[axis]))
    cell[axis] = Math.min(Math.max(0, last - 1), Math.floor(t))
    mix[axis] = t - cell[axis]
  }
  const [nx, ny, nz] = grid.counts
  for (let corner = 0; corner < 8; corner++) {
    const dx = corner & 1
    const dy = (corner >> 1) & 1
    const dz = corner >> 2
    const weight = (dx ? mix[0] : 1 - mix[0]) * (dy ? mix[1] : 1 - mix[1]) * (dz ? mix[2] : 1 - mix[2])
    if (weight === 0) continue
    const x = Math.min(nx - 1, cell[0] + dx)
    const y = Math.min(ny - 1, cell[1] + dy)
    const z = Math.min(nz - 1, cell[2] + dz)
    const start = ((z * ny + y) * nx + x) * STRIDE
    for (let i = 0; i < STRIDE; i++) out[i] += values[start + i] * weight
  }
  return out
}
