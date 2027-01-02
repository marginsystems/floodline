import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { extname, join, normalize } from 'node:path'
import type { Frame } from 'playwright-core'
import { FIRST_FLOOR } from '../src/sim/route.ts'
import { createWorld } from '../src/sim/world.ts'
import { launch, PATIENCE } from './harness.ts'

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg',
}
const SANDBOX = 'allow-scripts allow-pointer-lock allow-orientation-lock'
const PORT = 4319
const ORIGIN = `http://127.0.0.1:${PORT}`
const POLICY = `sandbox ${SANDBOX}; default-src 'self' ${ORIGIN} data: blob:; script-src 'self' ${ORIGIN} 'unsafe-inline' blob:; style-src 'self' ${ORIGIN} 'unsafe-inline'; connect-src 'self' ${ORIGIN} data: blob:`
const HOST = `<!doctype html><link rel="icon" href="data:,"><body style="margin:0;overflow:hidden"><iframe sandbox="${SANDBOX}" allow="fullscreen *; gamepad *; autoplay *" src="/b/test/" style="border:0;width:100vw;height:100vh;display:block"></iframe><script>window.scores=[];addEventListener('message',(e)=>scores.push(e.data))</script>`
const SHIM = `<script>window.OWA={score:(v)=>parent.postMessage(v,'*')}</script>`

const target = process.argv[2] ?? 'local'
const out = process.argv[3] ?? 'shots/play'
const [width, height] = (process.argv[4] ?? '1280x720').split('x').map(Number)
const patience = PATIENCE
const { total } = createWorld(1)
const at = (down: number): string => `#floor:text-is("${FIRST_FLOOR - down}")`
mkdirSync(out, { recursive: true })

async function serve(): Promise<Server> {
  const server = createServer((request, response) => {
    const path = normalize(new URL(request.url ?? '/', ORIGIN).pathname)
    if (path === '/') {
      response.setHeader('content-type', 'text/html')
      response.end(HOST)
      return
    }
    const file = path.endsWith('/') ? `${path}index.html` : path
    if (!file.startsWith('/b/test/')) {
      response.statusCode = 404
      response.end()
      return
    }
    readFile(join('dist', file.slice(8))).then(
      (body) => {
        response.writeHead(200, {
          'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
          'content-security-policy': POLICY,
          'access-control-allow-origin': '*',
        })
        response.end(file.endsWith('.html') ? body.toString().replace('<head>', `<head>${SHIM}`) : body)
      },
      () => {
        response.statusCode = 404
        response.end()
      },
    )
  })
  await new Promise<void>((done) => server.listen(PORT, '127.0.0.1', done))
  return server
}

const local = target === 'local'
const server = local ? await serve() : null
const browser = await launch(['--autoplay-policy=no-user-gesture-required'])
const problems: string[] = []
const began = Date.now()
const say = (line: string): void => console.log(`${((Date.now() - began) / 1000).toFixed(1)}s ${line}`)

try {
  const page = await browser.newPage({ viewport: { width, height } })
  page.setDefaultTimeout(patience)
  const ours = (url: string): boolean => url.includes('/b/')
  page.on('console', (message) => {
    if (message.type() !== 'error' && message.type() !== 'warning') return
    say(`[${message.type()}] ${message.text().slice(0, 600)}`)
    if (message.type() === 'error' && (local || ours(message.location().url))) problems.push(message.text())
  })
  page.on('pageerror', (error) => {
    say(`[pageerror] ${error.message}`)
    problems.push(error.message)
  })
  page.on('response', (response) => {
    if (response.status() >= 400 && ours(response.url())) problems.push(`${response.status()} ${response.url()}`)
  })
  const shot = (name: string): Promise<Buffer> =>
    page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 85, timeout: patience })

  await page.goto(local ? ORIGIN : target)
  let frame: Frame | undefined
  while (!frame) {
    frame = page.frames().find((f) => ours(f.url()))
    if (!frame) await page.waitForTimeout(250)
    assert.ok(Date.now() - began < patience, 'the game frame never appeared')
  }
  say(`frame ${frame.url()}`)
  const until = (selector: string): Promise<unknown> =>
    frame.waitForSelector(selector, { state: 'attached', timeout: patience })
  await until('#go:not([disabled]), #go:text("Unavailable")')
  assert.equal(await frame.textContent('#go'), 'Start the shift', (await frame.textContent('#body')) ?? '')
  say('loaded')
  await page.waitForTimeout(1500)
  await shot('1-title')

  await frame.click('#go')
  await until('body.playing')
  say('started')
  await until('body.ready')
  assert.equal(await frame.textContent('#floor'), String(FIRST_FLOOR))
  await page.waitForTimeout(2500)
  await shot('2-floor')

  await page.keyboard.press('KeyP')
  await until('body.paused')
  await frame.waitForFunction(
    () => getComputedStyle(document.getElementById('paused') ?? document.body).opacity === '1',
  )
  await shot('3-paused')
  await frame.click('#resume')
  await until('body:not(.paused)')
  say('pause works')

  await page.keyboard.press('KeyA')
  await frame.click('#press-left')
  await until(`#saved:text-is("1/${total}")`)
  say('the open button leaves the doors open and the first resident is saved')
  await until(at(1))
  await shot('3-descent')
  await until('body.ready')
  await until('#hint.bad.shown')
  await page.keyboard.press('KeyP')
  await until('body.paused')
  const veil = (display: string): Promise<void> =>
    frame.evaluate((value) => {
      const menu = document.getElementById('paused')
      if (menu) menu.style.display = value
    }, display)
  await veil('none')
  await shot('4-monster')
  await veil('')
  await page.keyboard.press('KeyP')
  await until('body:not(.paused)')
  await page.keyboard.press('Space')
  await until('body:not(.ready)')
  await until(at(2))
  say('monster shut out with Space')
  if (local) {
    const scores = await page.evaluate(() => (window as Window & { scores?: number[] }).scores ?? [])
    say(`scores ${scores.join(', ')}`)
    assert.deepEqual(scores, [100, 160])
  }
  await until('body.ready')
  await page.mouse.click(width / 2, height / 2)
  await until('#hint.bad.shown')
  say(`click shuts the doors: ${await frame.textContent('#hint')}`)
  await frame.click('#mute')
  assert.equal(await frame.textContent('#mute'), 'Sound off')
  await shot('5-after')
  assert.deepEqual(problems, [])
  say('playtest passed')
} finally {
  await browser.close()
  server?.close()
}
