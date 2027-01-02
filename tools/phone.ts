import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { swapImages } from './glb.ts'

const FACE = /_head_color$/
const SKIP = /_(?:base|hall|face)\.webp$/
const PICTURE = /\.(?:jpg|webp)$/
const JPEG = ['-c:v', 'mjpeg', '-q:v', '3']
const WEBP = ['-c:v', 'libwebp', '-quality', '90', '-compression_level', '6']
const root = resolve(import.meta.dirname, '../public')

function halve(data: Buffer, jpeg: boolean): Buffer {
  const scale = ['-vf', 'scale=iw/2:ih/2:flags=area', ...(jpeg ? JPEG : WEBP)]
  const run = spawnSync('ffmpeg', ['-v', 'error', '-i', '-', ...scale, '-f', 'image2pipe', '-'], {
    input: data,
    maxBuffer: 1 << 26,
  })
  if (run.status !== 0) throw Error(`ffmpeg failed: ${run.stderr.toString()}`)
  return run.stdout
}

const paths = ['bake', 'lobby', 'people'].flatMap((folder) =>
  readdirSync(join(root, folder)).map((name) => `${folder}/${name}`),
)
for (const path of paths) {
  const model = path.endsWith('.glb')
  if (!model && (!PICTURE.test(path) || SKIP.test(path))) continue
  const whole = readFileSync(join(root, path))
  const light = model
    ? swapImages(whole, (data, image) => (FACE.test(image.name) ? data : halve(data, image.mimeType === 'image/jpeg')))
    : halve(whole, path.endsWith('.jpg'))
  const out = join(root, 'phone', path)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, light)
  console.log(`${path}: ${(whole.length / 1e6).toFixed(2)} -> ${(light.length / 1e6).toFixed(2)} MB`)
}
