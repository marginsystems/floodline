import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

interface Picture {
  width: number
  height: number
  data: Float32Array
}
interface Box {
  left: number
  right: number
  top: number
  bottom: number
  middle: number
}
interface CastEntry {
  aspect: number
  scale: number[]
  head: number[][]
}

const CELL_W = 448
const CELL_H = 832
const PAD = 24
const root = resolve(import.meta.dirname, '..')

function ffmpeg(args: string[], input?: Buffer): Buffer {
  const run = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { input, maxBuffer: 1 << 28 })
  if (run.status !== 0) throw Error(`ffmpeg failed: ${run.stderr.toString()}`)
  return run.stdout
}

function load(path: string): Picture {
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path])
  const [width, height] = probe.stdout.toString().trim().split(',').map(Number)
  const raw = ffmpeg(['-i', path, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
  const data = new Float32Array(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const r = raw[i * 3] / 255
    const g = raw[i * 3 + 1] / 255
    const b = raw[i * 3 + 2] / 255
    const other = Math.max(r, b)
    const spill = g - other
    const alpha = 1 - Math.min(1, Math.max(0, (spill - 0.1) / 0.22))
    data[i * 4] = r
    data[i * 4 + 1] = Math.min(g, other + 0.03)
    data[i * 4 + 2] = b
    data[i * 4 + 3] = alpha
  }
  return { width, height, data }
}

function save(path: string, picture: Picture): void {
  const bytes = Buffer.alloc(picture.data.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = Math.round(Math.min(1, Math.max(0, picture.data[i])) * 255)
  ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${picture.width}x${picture.height}`, '-i', '-', path], bytes)
}

function figures({ width, height, data }: Picture): Box[] {
  const solid = (x: number, y: number): boolean => data[(y * width + x) * 4 + 3] > 0.5
  const columns = new Array<number>(width).fill(0)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (solid(x, y)) columns[x]++
  const cut = (around: number): number => {
    let best = around
    for (let x = around - 110; x < around + 110; x++)
      if (
        columns[x] < columns[best] ||
        (columns[x] === columns[best] && Math.abs(x - around) < Math.abs(best - around))
      )
        best = x
    return best
  }
  const edges = [0, cut(Math.round(width / 3)), cut(Math.round((width * 2) / 3)), width]
  return [0, 1, 2].map((n) => {
    const rows = new Array<number>(height).fill(0)
    let left = width
    let right = 0
    for (let y = 0; y < height; y++)
      for (let x = edges[n]; x < edges[n + 1]; x++)
        if (solid(x, y)) {
          rows[y]++
          left = Math.min(left, x)
          right = Math.max(right, x)
        }
    const top = rows.findIndex((count) => count > 3)
    const bottom = rows.findLastIndex((count) => count > 3)
    let sum = 0
    let weight = 0
    for (let y = Math.round(top + (bottom - top) * 0.25); y < top + (bottom - top) * 0.5; y++)
      for (let x = left; x <= right; x++)
        if (solid(x, y)) {
          sum += x
          weight++
        }
    return { left, right, top, bottom, middle: sum / weight }
  })
}

function blur(values: Float32Array, w: number, h: number, radius: number): Float32Array {
  let from = values.slice()
  let to = new Float32Array(values.length)
  const pass = (count: number, length: number, step: number, stride: number): void => {
    for (let line = 0; line < count; line++) {
      const at = (i: number): number => from[line * stride + Math.min(length - 1, Math.max(0, i)) * step]
      let sum = 0
      for (let i = -radius; i <= radius; i++) sum += at(i)
      for (let i = 0; i < length; i++) {
        to[line * stride + i * step] = sum / (radius * 2 + 1)
        sum += at(i + radius + 1) - at(i - radius)
      }
    }
    ;[from, to] = [to, from]
  }
  for (let k = 0; k < 2; k++) {
    pass(h, w, 1, w)
    pass(w, h, w, 1)
  }
  return from
}

function cut(name: string): CastEntry {
  const sheet = load(join(root, 'art', `cast_${name}.jpg`))
  const boxes = figures(sheet)
  const width = CELL_W * 3
  const color = new Float32Array(width * CELL_H * 4)
  const normal = new Float32Array(width * CELL_H * 4)
  const entry: CastEntry = { aspect: CELL_W / CELL_H, scale: [], head: [] }
  const tallest = boxes[0].bottom - boxes[0].top
  boxes.forEach((box, n) => {
    const tall = box.bottom - box.top
    const reach = Math.max(box.middle - box.left, box.right - box.middle) + 2
    const zoom = Math.min((CELL_H - PAD * 2) / tall, (CELL_W / 2 - PAD) / reach)
    entry.scale.push(Number((CELL_H / zoom / tallest).toFixed(4)))
    const cell = new Float32Array(CELL_W * CELL_H * 4)
    const alpha = new Float32Array(CELL_W * CELL_H)
    const luma = new Float32Array(CELL_W * CELL_H)
    for (let y = 0; y < CELL_H; y++)
      for (let x = 0; x < CELL_W; x++) {
        const sx = box.middle + (x - CELL_W / 2) / zoom
        const sy = box.bottom - (CELL_H - 6 - y) / zoom
        if (sx < box.left - 2 || sx > box.right + 2 || sy < box.top - 3 || sy > box.bottom + 3) continue
        const x0 = Math.max(0, Math.min(sheet.width - 2, Math.floor(sx)))
        const y0 = Math.max(0, Math.min(sheet.height - 2, Math.floor(sy)))
        const fx = Math.min(1, Math.max(0, sx - x0))
        const fy = Math.min(1, Math.max(0, sy - y0))
        const i = y * CELL_W + x
        for (let c = 0; c < 4; c++) {
          const at = (dx: number, dy: number): number => sheet.data[((y0 + dy) * sheet.width + x0 + dx) * 4 + c]
          cell[i * 4 + c] =
            (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy
        }
        alpha[i] = cell[i * 4 + 3]
        luma[i] = (cell[i * 4] * 0.3 + cell[i * 4 + 1] * 0.6 + cell[i * 4 + 2] * 0.1) * alpha[i]
      }
    const wide = blur(alpha, CELL_W, CELL_H, 22)
    const near = blur(alpha, CELL_W, CELL_H, 7)
    const fine = blur(luma, CELL_W, CELL_H, 2)
    const soft = blur(luma, CELL_W, CELL_H, 10)
    const bled = [0, 1, 2].map((c) =>
      blur(
        alpha.map((a, i) => a * cell[i * 4 + c]),
        CELL_W,
        CELL_H,
        6,
      ),
    )
    const cover = blur(alpha, CELL_W, CELL_H, 6)
    const bump = alpha.map((_, i) => wide[i] * 60 + near[i] * 14 + (fine[i] - soft[i]) * 9)
    let hx = 0
    let hw = 0
    const topRow = CELL_H - 6 - tall * zoom
    for (let y = Math.floor(topRow + tall * zoom * 0.02); y < topRow + tall * zoom * 0.12; y++)
      for (let x = 0; x < CELL_W; x++) {
        hx += x * alpha[y * CELL_W + x]
        hw += alpha[y * CELL_W + x]
      }
    entry.head.push([
      Number((hx / hw / CELL_W).toFixed(3)),
      Number((1 - (topRow + tall * zoom * 0.075) / CELL_H).toFixed(3)),
    ])
    for (let y = 0; y < CELL_H; y++)
      for (let x = 0; x < CELL_W; x++) {
        const i = y * CELL_W + x
        const o = (y * width + n * CELL_W + x) * 4
        for (let c = 0; c < 3; c++) {
          const fill = cover[i] > 0.01 ? bled[c][i] / cover[i] : 0.2
          color[o + c] = cell[i * 4 + c] * alpha[i] + fill * (1 - alpha[i])
        }
        color[o + 3] = alpha[i]
        const h = (dx: number, dy: number): number =>
          bump[Math.min(CELL_H - 1, Math.max(0, y + dy)) * CELL_W + Math.min(CELL_W - 1, Math.max(0, x + dx))]
        const gx = (h(2, 0) - h(-2, 0)) / 4
        const gy = (h(0, 2) - h(0, -2)) / 4
        const len = Math.hypot(gx, gy, 1)
        normal[o] = 0.5 - (gx / len) * 0.5
        normal[o + 1] = 0.5 + (gy / len) * 0.5
        normal[o + 2] = Math.min(1, Math.max(0, (1 - near[i]) * 2))
        normal[o + 3] = 1
      }
  })
  save(join(root, 'public/cast', `${name}.png`), { width, height: CELL_H, data: color })
  save(join(root, 'public/cast', `${name}_shape.png`), { width, height: CELL_H, data: normal })
  return entry
}

mkdirSync(join(root, 'public/cast'), { recursive: true })
mkdirSync(join(root, 'src/generated'), { recursive: true })
const names = readdirSync(join(root, 'art'))
  .filter((file) => file.startsWith('cast_'))
  .map((file) => file.slice(5, -4))
  .sort()
const cast = Object.fromEntries(names.map((name) => [name, cut(name)]))
writeFileSync(join(root, 'src/generated/cast.json'), JSON.stringify(cast, null, 2) + '\n')
console.log(JSON.stringify(cast))
