import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium, type Browser, type Page } from 'playwright-core'
import { preview } from 'vite'
import type { Phase } from '../src/sim/types.ts'

export const PATIENCE = 240000

export function launch(extra: string[] = []): Promise<Browser> {
  const linux = process.platform === 'linux'
  const windows = process.platform === 'win32'
  const mac = process.platform === 'darwin'
  return chromium.launch({
    headless: !windows,
    channel: linux ? 'chromium' : 'chrome',
    args: [
      '--mute-audio',
      ...extra,
      ...(linux ? ['--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'] : []),
      ...(mac ? ['--use-angle=metal', '--ignore-gpu-blocklist'] : []),
    ],
  })
}

export interface Harness {
  browser: Browser
  problems: string[]
  open(width: number, height: number, query?: string, scale?: number, touch?: boolean): Promise<Page>
  shot(page: Page, name: string, wait?: number): Promise<Buffer>
  sheet(columns?: number): Promise<void>
  close(): Promise<void>
}

export async function harness(out: string, port = 4317): Promise<Harness> {
  mkdirSync(out, { recursive: true })
  const server = await preview({ preview: { port, host: '127.0.0.1' }, logLevel: 'error' })
  const browser = await launch()
  const problems: string[] = []
  const shots: [string, Buffer][] = []
  return {
    browser,
    problems,
    async open(width, height, query = '', scale = 1, touch = false) {
      const page = await browser.newPage({
        viewport: { width, height },
        deviceScaleFactor: scale,
        hasTouch: touch,
        isMobile: touch,
      })
      page.setDefaultTimeout(PATIENCE)
      page.on('console', (message) => {
        if (message.type() !== 'error' && message.type() !== 'warning') return
        if (message.type() === 'error') problems.push(message.text())
        if (problems.length < 12) console.log(`[${message.type()}] ${message.text().slice(0, 2500)}`)
      })
      page.on('pageerror', (error) => {
        problems.push(error.message)
        console.log(`[pageerror] ${error.stack ?? error.message}`)
      })
      await page.addInitScript(() => localStorage.setItem('floodline.audio', '{"muted":true}'))
      await page.goto(`http://127.0.0.1:${port}/?debug&mute&seed=11${query}`)
      await page.waitForFunction(
        () => window.floodline !== undefined || document.getElementById('go')?.textContent === 'Unavailable',
      )
      if (problems.length) throw Error(problems[0])
      await page.evaluate(async () => {
        window.floodline?.hold(true)
        await window.floodline?.loaded()
        window.floodline?.advance(2.5)
      })
      return page
    },
    async shot(page, name, wait = 900) {
      await settle(page)
      await page.waitForTimeout(wait)
      const image = await page.screenshot({ type: 'jpeg', quality: 90, timeout: PATIENCE })
      writeFileSync(`${out}/${name}.jpg`, image)
      shots.push([name, image])
      const state = await page.evaluate(() => {
        const world = window.floodline?.world()
        return `${world?.phase} floor ${world?.floor.toFixed(1)} saved ${world?.saved.length}`
      })
      console.log(name, state)
      return image
    },
    async sheet(columns = 4) {
      if (!shots.length) return
      const page = await browser.newPage({ viewport: { width: columns * 480, height: 300 } })
      const cells = shots
        .map(
          ([name, image]) =>
            `<figure><img src="data:image/jpeg;base64,${image.toString('base64')}"><figcaption>${name}</figcaption></figure>`,
        )
        .join('')
      await page.setContent(
        `<style>body{margin:0;display:grid;grid-template-columns:repeat(${columns},480px);background:#111}figure{margin:0;position:relative}img{width:480px;height:270px;object-fit:contain;display:block}figcaption{position:absolute;left:4px;top:4px;color:#fff;background:#000a;font:12px monospace}</style>${cells}`,
      )
      writeFileSync(`${out}/sheet.jpg`, await page.screenshot({ type: 'jpeg', quality: 85, fullPage: true }))
      await page.close()
    },
    async close() {
      await browser.close()
      await server.close()
    },
  }
}

export async function settle(page: Page): Promise<void> {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
}

export const advance = (page: Page, seconds: number): Promise<void> =>
  page.evaluate((s) => window.floodline?.advance(s), seconds)

export const until = (page: Page, phase: Phase, extra = 0): Promise<void> =>
  page.evaluate(
    ([goal, more]) => {
      const hook = window.floodline
      if (!hook) return
      for (let i = 0; i < 1200 && hook.world().phase !== goal; i++) hook.advance(1 / 60)
      hook.advance(more)
    },
    [phase, extra] as const,
  )
