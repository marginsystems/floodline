import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import type { Page } from 'playwright-core'
import { harness } from './harness.ts'
import { writeScore } from './score.ts'
import { SHOTS, type Cue, type Shot } from './script.ts'
import { STEP } from '../src/sim/world.ts'

declare global {
  interface Window {
    reel?: { roll(ms: number): void }
  }
}

const out = process.argv[2] ?? 'shots/film'
const [width, height] = (process.argv[3] ?? '1920x1080').split('x').map(Number)
const fps = Number(process.argv[4] ?? 30)
if (!(fps > 0 && fps <= 60)) throw Error(`fps must be above 0 and at most 60, got ${process.argv[4]}`)
const mode = process.argv[5] ?? 'all'
const chosen = mode === 'all' || mode === 'join' ? undefined : mode.split(',')
const port = Number(process.argv[6] ?? 4327)
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg'
const scale = height / 720
mkdirSync(out, { recursive: true })

function run(args: string[]): string {
  const done = spawnSync(ffmpeg, ['-nostdin', '-hide_banner', '-y', ...args], { encoding: 'utf8' })
  if (done.status !== 0) throw Error(`ffmpeg failed: ${done.stderr}`)
  return done.stderr
}

const cue = (page: Page, c: Cue): Promise<void> =>
  page.evaluate((c) => {
    const hook = window.floodline
    if (!hook) return
    if (c.do === 'stage') hook.stage(c.staging)
    if (c.do === 'skip') hook.skip(c.stop, true)
    if (c.do === 'finish') hook.finish(c.saved)
    if (c.do === 'wait') hook.advance(c.seconds)
    if (c.do === 'press') hook.press()
    if (c.do === 'strike') hook.strike()
    if (c.do === 'auto') hook.auto(c.on)
  }, c)

const takeOver = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const ages = new WeakMap<Animation, number>()
    window.reel = {
      roll(ms) {
        for (const motion of document.getAnimations()) {
          const age = (ages.get(motion) ?? -ms) + ms
          ages.set(motion, age)
          motion.pause()
          motion.currentTime = age
        }
      },
    }
    const style = document.createElement('style')
    style.textContent = `#mute,#hint{display:none}
#slate{position:fixed;inset:0;z-index:9;pointer-events:none;display:grid;place-items:center;text-align:center}
#slate p{position:absolute;top:34px;margin:0;padding:8px 26px 12px;border-radius:4px;background:rgba(6,6,6,.6);font:italic 44px/1.2 Georgia,'DejaVu Serif',serif;color:#f3ecdc;text-shadow:0 2px 10px #000}
#slate i{position:absolute;inset:0;background:#000}`
    const layer = document.createElement('section')
    layer.id = 'slate'
    layer.innerHTML = '<p></p><i></i>'
    document.head.append(style)
    document.body.append(layer)
  })

const grab = async (page: Page, shot: Shot, t: number, seconds: number): Promise<Buffer> => {
  await page.evaluate(
    ([shot, t, step]) => {
      const hook = window.floodline
      const layer = document.getElementById('slate')
      if (!hook || !layer || !window.reel) throw Error('no film')
      hook.frame(step)
      window.reel.roll(step * 1000)
      const ease = (x: number): number => {
        const k = Math.min(1, Math.max(0, x))
        return k * k * (3 - 2 * k)
      }
      const [caption, dark] = [...layer.children].filter((e): e is HTMLElement => e instanceof HTMLElement)
      const [from, to] = shot.caption?.at ?? [0, 0]
      const a = shot.caption ? (from <= 0 ? 1 : ease((t - from) / 0.3)) * (1 - ease((t - to + 0.3) / 0.3)) : 0
      caption.textContent = shot.caption?.text ?? ''
      caption.style.opacity = String(a)
      caption.style.transform = `translateY(${(1 - a) * -8}px)`
      dark.style.opacity = String(
        Math.max(
          shot.fadeIn ? 1 - ease(t / shot.fadeIn) : 0,
          shot.fadeOut ? ease((t - shot.seconds + shot.fadeOut) / shot.fadeOut) : 0,
        ),
      )
    },
    [shot, t, seconds] as const,
  )
  return page.screenshot({ type: 'jpeg', quality: 95, timeout: 120000 })
}

const kit = mode === 'join' ? null : await harness(out, port)
const parts: string[] = []
let total = 0
let dawn = Infinity
const hits: number[] = []
const nameOf = (i: number, shot: Shot): string => `${out}/${String(i).padStart(2, '0')}-${shot.name}`

async function film(page: Page): Promise<void> {
  for (const [i, shot] of SHOTS.entries()) {
    if (chosen && !chosen.includes(shot.name)) continue
    const began = Date.now()
    await cue(page, { do: 'auto', on: false })
    for (const c of shot.setup) await cue(page, c)
    await page.evaluate(() => {
      window.floodline?.frame(1 / 60)
      window.reel?.roll(0)
      window.reel?.roll(5000)
    })
    const count = Math.round(shot.seconds * fps)
    await page.evaluate((s) => window.floodline?.listen(s), count / fps)
    const file = nameOf(i, shot)
    const encoder = spawn(
      ffmpeg,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'image2pipe',
        '-framerate',
        String(fps),
        '-i',
        '-',
        '-c:v',
        'libx264',
        '-preset',
        'medium',
        '-crf',
        '14',
        '-pix_fmt',
        'yuv420p',
        `${file}.mp4`,
      ],
      { stdio: ['pipe', 'inherit', 'inherit'] },
    )
    const pending = [...(shot.cues ?? [])]
    for (let f = 0; f < count; f++) {
      const t = f / fps
      while (pending.length && pending[0].at <= t) {
        const next = pending.shift()
        if (next) await cue(page, next.cue)
      }
      const ticks = Math.round((f + 1) / fps / STEP) - Math.round(f / fps / STEP)
      const image = await grab(page, shot, t, ticks * STEP)
      if (f === Math.floor(count / 2)) writeFileSync(`${file}.jpg`, image)
      if (!encoder.stdin.write(image)) await once(encoder.stdin, 'drain')
    }
    encoder.stdin.end()
    await once(encoder, 'close')
    const sound = (await page.evaluate(() => window.floodline?.heard())) ?? ''
    writeFileSync(`${file}.wav`, Buffer.from(sound, 'base64'))
    const length = count / fps
    run([
      '-i',
      `${file}.mp4`,
      '-i',
      `${file}.wav`,
      '-af',
      `volume=${shot.gain ?? 1},afade=t=in:d=0.04,afade=t=out:st=${length - 0.06}:d=0.06`,
      '-c:v',
      'copy',
      '-c:a',
      'pcm_s16le',
      '-t',
      String(length),
      `${file}.mkv`,
    ])
    console.log(`${shot.name}: ${count} frames in ${((Date.now() - began) / 1000).toFixed(0)} s`)
  }
}

if (kit) {
  try {
    const page = await kit.open(Math.round(width / scale), Math.round(height / scale), '', scale)
    await page.evaluate(() => window.floodline?.toggle('grain', false))
    await takeOver(page)
    await film(page)
  } finally {
    await kit.close()
  }
  if (kit.problems.length) process.exitCode = 1
}
if (chosen) process.exit(process.exitCode ?? 0)

for (const [i, shot] of SHOTS.entries()) {
  parts.push(`${nameOf(i, shot)}.mkv`)
  if (shot.hit) hits.push(total)
  if (shot.dawn) dawn = total
  total += Math.round(shot.seconds * fps) / fps
}

writeFileSync(`${out}/parts.txt`, parts.map((p) => `file '${p.split('/').pop()}'`).join('\n'))
run(['-f', 'concat', '-safe', '0', '-i', `${out}/parts.txt`, '-c', 'copy', `${out}/joined.mkv`])
writeScore(`${out}/score.wav`, { seconds: total, dawn: Math.min(dawn, total), hits })
run([
  '-i',
  `${out}/joined.mkv`,
  '-i',
  `${out}/score.wav`,
  '-filter_complex',
  '[0:a]volume=1.4[g];[1:a]volume=0.5[s];[g][s]amix=inputs=2:normalize=0,loudnorm=I=-15:TP=-2:LRA=11,aresample=48000,alimiter=limit=0.7:level=false[a]',
  '-map',
  '0:v',
  '-map',
  '[a]',
  '-c:v',
  'libx264',
  '-preset',
  'slow',
  '-crf',
  '18',
  '-maxrate',
  '16M',
  '-bufsize',
  '32M',
  '-pix_fmt',
  'yuv420p',
  '-profile:v',
  'high',
  '-ar',
  '48000',
  '-c:a',
  'aac',
  '-b:a',
  '192k',
  '-movflags',
  '+faststart',
  `${out}/floodline.mp4`,
])
run([
  '-i',
  `${out}/floodline.mp4`,
  '-vf',
  `fps=1,scale=384:-1,tile=6x${Math.ceil(total / 6)}`,
  '-frames:v',
  '1',
  '-q:v',
  '3',
  `${out}/sheet.jpg`,
])
console.log(`wrote ${out}/floodline.mp4`)
