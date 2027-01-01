import { writeFileSync } from 'node:fs'
import { PEOPLE } from '../src/sim/route.ts'
import type { Cast } from '../src/sim/types.ts'
import { harness } from './harness.ts'

const out = process.argv[2] ?? 'shots/gait'
const chosen = process.argv[3] && process.argv[3] !== 'all' ? process.argv[3].split(',') : null
const running = process.argv[4] === 'run'
const cast: Cast[] = [...PEOPLE, 'stalker']
const kit = await harness(out, 4325)

try {
  const page = await kit.open(480, 640, '&clean')
  await page.evaluate(() => window.floodline?.toggle('grain', false))
  const rows: string[] = []
  for (const who of cast.filter((c) => !chosen || chosen.includes(c))) {
    const result = await page.evaluate(
      ([c, run]) => {
        const hook = window.floodline
        if (!hook) throw Error('no hook')
        const tell = c === 'stalker' ? 'stalker' : 'none'
        hook.angle(null)
        hook.stage({ tell, z: run ? -7 : -5.5, cast: c, mood: 'calm', running: run })
        const world = hook.world()
        if (c === 'stalker') world.visitors = world.visitors.filter((v) => v.cast === 'stalker')
        const v = world.visitors[0]
        const cycle = world.gaits[c][v.gait].cycle
        const span = cycle / v.speed
        hook.angle({
          from: [0.9, 1.1, 2.6],
          to: [0.9, 1.1, 2.6],
          look: [0, 0.92, 0],
          fov: 46,
          seconds: 1,
          follow: 'ride',
        })
        hook.advance(0.1)
        const track: number[][] = []
        const images: string[] = []
        const steps = Math.round(span * 60)
        for (let i = 0; i < steps; i++) {
          if (images.length < 8 && i >= (images.length * steps) / 8) images.push(hook.grab(1 / 60, 'image/jpeg'))
          else hook.advance(1 / 60)
          track.push(hook.feet())
        }
        let drift = 0
        let low = 9
        for (const o of [0, 3]) {
          const floor = Math.min(...track.map((f) => f[o + 1]))
          low = Math.min(low, floor)
          for (let i = 1; i < track.length; i++)
            if (track[i][o + 1] < floor + 0.005 && track[i - 1][o + 1] < floor + 0.005)
              drift += Math.hypot(track[i][o] - track[i - 1][o], track[i][o + 2] - track[i - 1][o + 2])
        }
        return { images, drift, low, speed: v.speed, span, gait: v.gait }
      },
      [who, running] as const,
    )
    console.log(
      `${who} ${result.gait} ${result.speed.toFixed(2)} m/s cycle ${result.span.toFixed(2)} s toe low ${result.low.toFixed(3)} planted drift ${(result.drift * 100).toFixed(1)} cm per cycle`,
    )
    rows.push(`<div><b>${who}</b>${result.images.map((src) => `<img src="${src}">`).join('')}</div>`)
  }
  const sheet = await kit.browser.newPage({ viewport: { width: 1920, height: 320 } })
  await sheet.setContent(
    `<style>body{margin:0;background:#000}div{position:relative;display:flex}img{width:240px;height:320px}b{position:absolute;left:6px;top:4px;color:#fff;font:16px monospace}</style>${rows.join('')}`,
  )
  writeFileSync(`${out}/gait.jpg`, await sheet.screenshot({ type: 'jpeg', quality: 85, fullPage: true }))
} finally {
  await kit.close()
}
if (kit.problems.length) process.exitCode = 1
