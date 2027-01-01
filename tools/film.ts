import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import type { Page } from 'playwright-core'
import { harness } from './harness.ts'
import { writeScore } from './score.ts'
import { SHOTS, type Cue, type Shot } from './script.ts'
import { STEP } from '../src/sim/world.ts'

const out = process.argv[2] ?? 'shots/film'
const [width, height] = (process.argv[3] ?? '1920x1080').split('x').map(Number)
const fps = Number(process.argv[4] ?? 30)
if (!(fps > 0 && fps <= 60)) throw Error(`fps must be above 0 and at most 60, got ${process.argv[4]}`)
const mode = process.argv[5] ?? 'all'
const chosen = mode === 'all' || mode === 'join' ? undefined : mode.split(',')
const port = Number(process.argv[6] ?? 4327)
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg'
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
    if (c.do === 'skip') hook.skip(c.index)
    if (c.do === 'finish') hook.finish(c.saved)
    if (c.do === 'angle') hook.angle(c.angle)
    if (c.do === 'wait') hook.advance(c.seconds)
    if (c.do === 'press') hook.press()
    if (c.do === 'strike') hook.strike()
    if (c.do === 'auto') hook.auto(c.on)
  }, c)

async function prepare(page: Page, shot: Shot): Promise<void> {
  await page.evaluate((s) => {
    const layer = document.createElement('canvas')
    layer.width = innerWidth
    layer.height = innerHeight
    layer.id = 'film'
    document.getElementById('film')?.remove()
    layer.style.display = 'none'
    document.body.append(layer)
    document.body.dataset.film = JSON.stringify(s)
  }, shot)
}

const grab = (page: Page, t: number, seconds: number): Promise<string> =>
  page.evaluate(
    ([t, step]) => {
      const hook = window.floodline
      const game = document.getElementById('game')
      const layer = document.getElementById('film')
      if (!hook || !(game instanceof HTMLCanvasElement) || !(layer instanceof HTMLCanvasElement)) throw Error('no film')
      const shot = JSON.parse(document.body.dataset.film ?? '{}') as Shot
      const ctx = layer.getContext('2d')
      if (!ctx) throw Error('no canvas')
      hook.frame(step)
      const { width: w, height: h } = layer
      ctx.globalAlpha = 1
      ctx.drawImage(game, 0, 0, w, h)
      const ease = (x: number): number => {
        const k = Math.min(1, Math.max(0, x))
        return k * k * (3 - 2 * k)
      }
      const u = h / 1080
      if (shot.caption) {
        const [from, to] = shot.caption.at
        const a = ease((t - from) / 0.4) * (1 - ease((t - to + 0.4) / 0.4))
        if (a > 0) {
          const shade = ctx.createLinearGradient(0, h * 0.7, 0, h)
          shade.addColorStop(0, 'rgba(0,0,0,0)')
          shade.addColorStop(1, 'rgba(0,0,0,.7)')
          ctx.globalAlpha = a
          ctx.fillStyle = shade
          ctx.fillRect(0, h * 0.7, w, h * 0.3)
          ctx.fillStyle = '#efe8d8'
          ctx.textAlign = 'center'
          ctx.font = `italic ${64 * u}px Georgia, 'DejaVu Serif', serif`
          ctx.shadowColor = '#000'
          ctx.shadowBlur = 18 * u
          ctx.fillText(shot.caption.text, w / 2, h - (110 - (1 - a) * 10) * u)
          ctx.shadowBlur = 0
        }
      }
      if (shot.title) {
        const a = ease((t - shot.title) / 1.2)
        ctx.globalAlpha = a * 0.62
        ctx.fillStyle = '#050607'
        ctx.fillRect(0, 0, w, h)
        ctx.globalAlpha = a
        ctx.textAlign = 'center'
        ctx.fillStyle = '#efe8d8'
        ctx.font = `${170 * u}px Georgia, 'DejaVu Serif', serif`
        ctx.letterSpacing = `${(1 - a) * 12 * u}px`
        ctx.fillText('Floodline', w / 2, h * 0.5)
        ctx.letterSpacing = `${5 * u}px`
        ctx.fillStyle = '#ffb35c'
        ctx.font = `600 ${34 * u}px 'Helvetica Neue', Arial, 'DejaVu Sans', sans-serif`
        ctx.globalAlpha = ease((t - shot.title - 0.8) / 0.8)
        ctx.fillText('PLAY FREE AT FLOODLINE.OPENWEBARCADE.COM', w / 2, h * 0.5 + 90 * u)
        ctx.letterSpacing = '0px'
      }
      const dark = Math.max(
        shot.fadeIn ? 1 - ease(t / shot.fadeIn) : 0,
        shot.fadeOut ? ease((t - shot.seconds + shot.fadeOut) / shot.fadeOut) : 0,
      )
      if (dark > 0) {
        ctx.globalAlpha = dark
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, w, h)
      }
      return layer.toDataURL('image/jpeg', 0.95).split(',')[1]
    },
    [t, seconds] as const,
  )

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
    await cue(page, { do: 'angle', angle: null })
    await cue(page, { do: 'auto', on: false })
    for (const c of shot.setup) await cue(page, c)
    await prepare(page, shot)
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
      const image = Buffer.from(await grab(page, t, ticks * STEP), 'base64')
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
    const page = await kit.open(width, height, '&clean')
    await page.evaluate(() => window.floodline?.toggle('grain', false))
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
  if (shot.title !== undefined) dawn = total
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
