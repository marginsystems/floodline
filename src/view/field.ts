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
  const [nx, ny, nz] = grid.counts
  const tx = Math.min(nx - 1, Math.max(0, (at[0] - grid.origin[0]) / grid.spacing[0]))
  const ty = Math.min(ny - 1, Math.max(0, (at[1] - grid.origin[1]) / grid.spacing[1]))
  const tz = Math.min(nz - 1, Math.max(0, (at[2] - grid.origin[2]) / grid.spacing[2]))
  const cx = Math.min(Math.max(0, nx - 2), Math.floor(tx))
  const cy = Math.min(Math.max(0, ny - 2), Math.floor(ty))
  const cz = Math.min(Math.max(0, nz - 2), Math.floor(tz))
  const mx = tx - cx
  const my = ty - cy
  const mz = tz - cz
  for (let corner = 0; corner < 8; corner++) {
    const dx = corner & 1
    const dy = (corner >> 1) & 1
    const dz = corner >> 2
    const weight = (dx ? mx : 1 - mx) * (dy ? my : 1 - my) * (dz ? mz : 1 - mz)
    if (weight === 0) continue
    const x = Math.min(nx - 1, cx + dx)
    const y = Math.min(ny - 1, cy + dy)
    const z = Math.min(nz - 1, cz + dz)
    const start = ((z * ny + y) * nx + x) * STRIDE
    for (let i = 0; i < STRIDE; i++) out[i] += values[start + i] * weight
  }
  return out
}
