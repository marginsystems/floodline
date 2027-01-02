import { writeFileSync } from 'node:fs'
import type { Cast } from '../src/sim/types.ts'
import { PEOPLE } from '../src/sim/route.ts'
import { harness } from './harness.ts'

type Vec = [number, number, number]
interface View {
  from: Vec
  look: Vec
  fov: number
}

const VIEWS: Record<string, View> = {
  front: { from: [0, 1.05, 3.1], look: [0, 0.92, 0], fov: 38 },
  side: { from: [3.1, 1.05, 0.2], look: [0, 0.92, 0], fov: 38 },
  hands: { from: [0.1, 1.35, 1.35], look: [0, 1.02, 0.1], fov: 36 },
  low: { from: [0.45, 0.85, 1.3], look: [0, 0.9, 0.1], fov: 36 },
  legs: { from: [0, 0.6, 2.2], look: [0, 0.5, 0], fov: 32 },
}

const [out = 'shots/look', who = 'all', views = 'front', gait = 'walk', port = '4331'] = process.argv.slice(2)
const cast: Cast[] = who === 'all' ? [...PEOPLE, 'stalker'] : (who.split(',') as Cast[])
const kit = await harness(out, Number(port))
const size = { width: 300, height: 400 }
try {
  const page = await kit.open(size.width * 2, size.height * 2, '&clean')
  await page.evaluate(() => window.floodline?.toggle('grain', false))
  for (const view of views.split(',')) {
    const rows: string[] = []
    for (const c of cast) {
      const images = await page.evaluate(
        ([cast, view, gait]) => {
          const hook = window.floodline
          if (!hook) throw Error('no hook')
          hook.angle(null)
          const run = gait === 'run'
          hook.stage({
            tell: cast === 'stalker' ? 'stalker' : 'none',
            z: run ? -7 : -5.5,
            cast,
            mood: 'calm',
            running: run,
            alone: cast === 'stalker',
          })
          const world = hook.world()
          const v = world.visitors[0]
          const span = gait === 'idle' ? 3 : world.gaits[cast][v.gait].cycle / v.speed
          hook.angle({ from: view.from, to: view.from, look: view.look, fov: view.fov, seconds: 1, follow: 'ride' })
          hook.advance(0.1)
          const images: string[] = []
          const steps = Math.round(span * 60)
          for (let i = 0; i < steps; i++) {
            if (images.length < 8 && i >= (images.length * steps) / 8) images.push(hook.grab(1 / 60, 'image/jpeg'))
            else hook.advance(1 / 60)
          }
          return images
        },
        [c, VIEWS[view], gait] as const,
      )
      rows.push(`<div><b>${c}</b>${images.map((src) => `<img src="${src}">`).join('')}</div>`)
    }
    const sheet = await kit.browser.newPage({ viewport: { width: 8 * size.width, height: size.height } })
    await sheet.setContent(
      `<style>body{margin:0;background:#000}div{position:relative;display:flex}img{width:${size.width}px;height:${size.height}px}b{position:absolute;left:6px;top:4px;color:#fff;font:16px monospace}</style>${rows.join('')}`,
    )
    writeFileSync(`${out}/${view}.jpg`, await sheet.screenshot({ type: 'jpeg', quality: 88, fullPage: true }))
    await sheet.close()
    console.log(view, 'done')
  }
} finally {
  await kit.close()
}
