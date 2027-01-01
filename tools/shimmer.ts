import { writeFileSync } from 'node:fs'
import { TRAVEL_TIME } from '../src/sim/descent.ts'
import { harness, until } from './harness.ts'

interface Measure {
  mean: number
  flicker: number
  hot: number
  map: string
}

const out = process.argv[2] ?? 'shots/shimmer'
const frames = Number(process.argv[3] ?? 24)
const kit = await harness(out, 4321)

try {
  const page = await kit.open(1280, 720)
  const measure = (): Promise<Measure> =>
    page.evaluate(async (count) => {
      const hook = window.floodline
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!hook || !ctx) throw Error('no hook')
      const read = async (): Promise<Float32Array> => {
        const image = new Image()
        image.src = hook.grab(1 / 60)
        await image.decode()
        canvas.width = image.width
        canvas.height = image.height
        ctx.drawImage(image, 0, 0)
        const { data } = ctx.getImageData(0, 0, image.width, image.height)
        const luma = new Float32Array(image.width * image.height)
        for (let i = 0; i < luma.length; i++)
          luma[i] = 0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]
        return luma
      }
      let a = await read()
      let b = await read()
      const sum = new Float32Array(a.length)
      let change = 0
      for (let f = 0; f < count; f++) {
        const c = await read()
        for (let i = 0; i < a.length; i++) {
          const d1 = b[i] - a[i]
          const d2 = c[i] - b[i]
          change += Math.abs(d2)
          if (d1 * d2 < 0) sum[i] += Math.min(Math.abs(d1), Math.abs(d2))
        }
        a = b
        b = c
      }
      const view = ctx.createImageData(canvas.width, canvas.height)
      let total = 0
      let hot = 0
      for (let i = 0; i < sum.length; i++) {
        const v = sum[i] / count
        total += v
        if (v > 2) hot++
        view.data.set([Math.min(255, v * 60), b[i] * 0.3, b[i] * 0.3, 255], i * 4)
      }
      ctx.putImageData(view, 0, 0)
      const n = sum.length
      return { mean: change / n / count, flicker: total / n, hot: (hot / n) * 100, map: canvas.toDataURL('image/png') }
    }, frames)

  const record = async (name: string): Promise<void> => {
    const { map, ...numbers } = await measure()
    writeFileSync(`${out}/${name}.png`, Buffer.from(map.split(',')[1], 'base64'))
    console.log(
      `${name}: change ${numbers.mean.toFixed(3)} flicker ${numbers.flicker.toFixed(4)} hot ${numbers.hot.toFixed(3)}%`,
    )
  }
  await page.evaluate(() => window.floodline?.toggle('grain', false))
  await record('title')
  await page.evaluate(() => window.floodline?.press())
  await until(page, 'opening', 0.8)
  await record('start')
  const empty = 3
  await page.evaluate((index) => {
    const stop = window.floodline?.world().stops[index]
    if (stop) Object.assign(stop, { visitors: [], puddle: true })
  }, empty)
  for (const smooth of [true, false]) {
    await page.evaluate(
      ([index, on, travel]) => {
        const hook = window.floodline
        if (!hook) return
        hook.world().stops[index].mood = 'calm'
        hook.toggle('smooth', on)
        hook.skip(index)
        hook.advance(travel + 2.5)
      },
      [empty, smooth, TRAVEL_TIME] as const,
    )
    await record(smooth ? 'hall-smaa' : 'hall-msaa')
  }
  await page.evaluate((index) => {
    window.floodline?.toggle('smooth', true)
    window.floodline?.skip(index)
  }, empty)
  await until(page, 'open', 0.5)
  await page.evaluate(() => window.floodline?.press())
  await until(page, 'shut')
  await record('doors')
} finally {
  await kit.close()
}
if (kit.problems.length) process.exitCode = 1
