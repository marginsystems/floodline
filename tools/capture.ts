import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium, type Page } from 'playwright-core'
import { preview } from 'vite'
import type { Cast, Tell } from '../src/sim/types.ts'

const out = process.argv[2] ?? 'shots'
const only = process.argv[3] ?? 'all'
const linux = process.platform === 'linux'
const windows = process.platform === 'win32'
mkdirSync(out, { recursive: true })

const server = await preview({ preview: { port: 4317, host: '127.0.0.1' }, logLevel: 'error' })
const browser = await chromium.launch({
  headless: !windows,
  channel: windows ? 'chrome' : linux ? 'chromium' : undefined,
  args: [
    '--mute-audio',
    ...(linux ? ['--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'] : []),
  ],
})
let problems = 0

async function open(width: number, height: number): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height } })
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      if (message.type() === 'error') problems++
      console.log(`[${message.type()}] ${message.text().slice(0, 2500)}`)
    }
  })
  page.on('pageerror', (error) => {
    problems++
    console.log(`[pageerror] ${error.stack ?? error.message}`)
  })
  await page.addInitScript(() => localStorage.setItem('floodline.audio', '{"muted":true}'))
  await page.goto('http://127.0.0.1:4317/?debug&mute&seed=11')
  await page.waitForFunction(() => window.floodline !== undefined, null, { timeout: 120000 })
  await page.evaluate(() => {
    window.floodline?.hold(true)
    window.floodline?.advance(2)
  })
  return page
}

const shots: [string, Buffer][] = []
async function shot(page: Page, name: string, wait = 900): Promise<void> {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.waitForTimeout(wait)
  const image = await page.screenshot({ type: 'jpeg', quality: 88, timeout: 120000 })
  writeFileSync(`${out}/${name}.jpg`, image)
  shots.push([name, image])
  const state = await page.evaluate(() => {
    const world = window.floodline?.world()
    return `${world?.phase} floor ${world?.floor.toFixed(1)} saved ${world?.saved.length}`
  })
  console.log(name, state)
}

async function pose(page: Page, name: string, tell: Tell, z: number, cast?: Cast): Promise<void> {
  await page.evaluate(([t, at, c]) => window.floodline?.stage(t, at, c), [tell, z, cast] as const)
  await shot(page, name)
}

const advance = (page: Page, seconds: number): Promise<void> =>
  page.evaluate((s) => window.floodline?.advance(s), seconds)

try {
  const page = await open(1280, 720)
  console.log(JSON.stringify(await page.evaluate(() => window.floodline?.report())))
  if (only === 'all' || only === 'flow') {
    await shot(page, 'title')
    await page.click('#go')
    await advance(page, 0.8)
    await shot(page, 'travel')
    await advance(page, 1.4)
    await shot(page, 'opening')
    await advance(page, 3)
    await shot(page, 'approach')
    await advance(page, 2.2)
    await shot(page, 'boarding')
  }
  if (only === 'quick') {
    await pose(page, 'q-silhouette', 'none', -7.8, 'coat')
    await pose(page, 'q-human', 'none', -3, 'coat')
    await pose(page, 'q-mirror', 'mirror', -4.2, 'nurse')
    await pose(page, 'q-neck', 'neck', -3, 'clerk')
  }
  if (only === 'all' || only === 'live') {
    await page.evaluate(() => {
      window.floodline?.skip(1)
      window.floodline?.advance(1.5)
      window.floodline?.hold(false)
    })
    const began = Date.now()
    for (let i = 0; i < 6; i++) await shot(page, `live-${i}`, 700)
    const ticks = await page.evaluate(async () => {
      const start = window.floodline?.world().tick ?? 0
      let frames = 0
      const t0 = performance.now()
      await new Promise<void>((done) => {
        const next = (): void => {
          frames++
          if (performance.now() - t0 < 3000) requestAnimationFrame(next)
          else done()
        }
        requestAnimationFrame(next)
      })
      return { fps: frames / ((performance.now() - t0) / 1000), ticks: (window.floodline?.world().tick ?? 0) - start }
    })
    console.log('live', JSON.stringify(ticks), `${Date.now() - began} ms`)
    await page.evaluate(() => window.floodline?.hold(true))
  }
  if (only === 'all' || only === 'cast') {
    await pose(page, 'silhouette', 'none', -7.8, 'coat')
    await pose(page, 'human', 'none', -3, 'coat')
    await pose(page, 'twist', 'twist', -3.2)
    await pose(page, 'neck', 'neck', -3, 'clerk')
    await pose(page, 'stretch', 'stretch', -3.2, 'guard')
    await pose(page, 'mirror', 'mirror', -4.2, 'nurse')
    await pose(page, 'hollow', 'hollow', -4.2, 'worker')
    await pose(page, 'eyes', 'eyes', -3.2, 'granny')
    await pose(page, 'chase', 'stalker', -1.6)
    await page.keyboard.press('Space')
    await advance(page, 0.15)
    await shot(page, 'closing', 300)
    await advance(page, 1.2)
    await shot(page, 'pound')
    await pose(page, 'near', 'twist', -0.5)
    await advance(page, 0.6)
    await shot(page, 'caught', 300)
    await advance(page, 2)
    await shot(page, 'dead', 1500)
  }
  if (only === 'all' || only === 'layers') {
    await pose(page, 'layers-all', 'none', -4, 'guard')
    for (const layer of ['baked', 'probes', 'mirror', 'live'] as const) {
      await page.evaluate((l) => window.floodline?.toggle(l, false), layer)
      await shot(page, `no-${layer}`, 300)
      await page.evaluate((l) => window.floodline?.toggle(l, true), layer)
    }
  }
  if (only === 'all' || only === 'end') {
    await page.evaluate(() => {
      const hook = window.floodline
      if (!hook) return
      const world = hook.world()
      world.saved.push('nurse', 'clerk', 'granny', 'guard')
      world.lost.push('coat')
      hook.skip(world.stops.length - 1)
      hook.advance(3)
      hook.press()
      hook.advance(8)
    })
    await shot(page, 'escaped', 1500)
  }
  console.log(JSON.stringify(await page.evaluate(() => window.floodline?.report())))
  await page.close()
  if (only === 'all' || only === 'phone') {
    const phone = await open(390, 844)
    await shot(phone, 'phone-title')
    await pose(phone, 'phone-play', 'twist', -3.2)
    await phone.close()
  }
  const sheet = await browser.newPage({ viewport: { width: 1920, height: 400 } })
  const cells = shots
    .map(
      ([name, image]) =>
        `<figure><img src="data:image/jpeg;base64,${image.toString('base64')}"><figcaption>${name}</figcaption></figure>`,
    )
    .join('')
  await sheet.setContent(
    `<style>body{margin:0;display:grid;grid-template-columns:repeat(4,480px);background:#111}figure{margin:0;position:relative}img{width:480px;height:270px;object-fit:contain;display:block}figcaption{position:absolute;left:4px;top:4px;color:#fff;background:#000a;font:12px monospace}</style>${cells}`,
  )
  writeFileSync(`${out}/sheet.jpg`, await sheet.screenshot({ type: 'jpeg', quality: 85, fullPage: true }))
} finally {
  await browser.close()
  await server.close()
}
if (problems) process.exitCode = 1
