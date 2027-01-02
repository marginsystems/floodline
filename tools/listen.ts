import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import type { Staging } from '../src/debug.ts'
import { harness } from './harness.ts'

interface Scene {
  name: string
  seconds: number
  press?: number
  staging?: Staging
  snag?: boolean
}

interface Level {
  name: string
  loudest: number
  peak: number
}

const FRAMES = 15
const calm = { mood: 'calm', played: true } as const
const only = process.argv[3]?.split(',')
const EVERY: readonly Scene[] = [
  { name: 'ride', seconds: 6, press: 0.2, staging: { ...calm, tell: 'none', cast: 'clerk', z: -2, start: -3 } },
  { name: 'resident', seconds: 6, staging: { ...calm, tell: 'none', cast: 'courier', z: -6, start: -7 } },
  { name: 'mimic', seconds: 5, press: 0.6, staging: { ...calm, tell: 'eyes', cast: 'nurse', z: -3, start: -6 } },
  { name: 'snap', seconds: 4, press: 1, staging: { ...calm, tell: 'neck', cast: 'guard', z: -6, start: -8 } },
  { name: 'pry', seconds: 7, press: 0.6, staging: { ...calm, tell: 'neck', cast: 'worker', z: -5, pry: true } },
  { name: 'stranded', seconds: 5, press: 0.6, staging: { ...calm, tell: 'none', cast: 'elder', z: -2.5, start: -5 } },
  { name: 'caught', seconds: 4, staging: { ...calm, tell: 'pin', cast: 'lady', z: -1.5, start: -6 } },
  {
    name: 'ambush',
    seconds: 4,
    press: 1.8,
    staging: { tell: 'stalker', alone: true, running: true, start: -10.5, z: -9, stop: 12, mood: 'blackout' },
  },
  {
    name: 'chase',
    seconds: 5,
    press: 3.2,
    staging: { tell: 'stalker', cast: 'hoodie', start: -8.5, z: -7.5, stop: 13, mood: 'alarm' },
  },
  { name: 'stuck', seconds: 8.5, snag: true },
  { name: 'door', seconds: 4, staging: { ...calm, tell: 'none', cast: 'elder', z: 0, side: -1, closed: true } },
  { name: 'morning', seconds: 14 },
]
const SCENES = EVERY.filter(({ name }) => !only || only.includes(name))

const out = process.argv[2] ?? 'shots/sound'
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg'

function measure(name: string): Level {
  const filter = 'astats=measure_perchannel=none,ebur128=metadata=1,ametadata=print:key=lavfi.r128.M:file=-'
  const args = ['-nostdin', '-hide_banner', '-i', `${out}/${name}.wav`, '-af', filter, '-f', 'null', '-']
  const done = spawnSync(ffmpeg, args, { encoding: 'utf8' })
  assert.equal(done.status, 0, done.stderr)
  const moments = [...done.stdout.matchAll(/lavfi\.r128\.M=(-?[\d.]+)/g)].map((found) => Number(found[1]))
  assert.ok(moments.length > 0, `${name} printed no momentary loudness`)
  return {
    name,
    loudest: Math.max(...moments),
    peak: Number(/Peak level dB: (-?[\d.]+)/.exec(done.stderr)?.[1]),
  }
}

const kit = await harness(out, 4324)
try {
  const page = await kit.open(160, 90)
  for (const scene of SCENES) {
    const sound = await page.evaluate(
      async ([{ staging, seconds, press, snag }, frames]) => {
        const hook = window.floodline
        if (!hook) throw Error('no hook')
        if (staging) hook.stage(staging)
        else if (snag) {
          hook.skip(5, true)
          hook.world().snag = 5
        } else hook.finish(99)
        await hook.listen(seconds)
        for (let i = 0; i < seconds * frames; i++) {
          if (press !== undefined && i === Math.round(press * frames)) hook.press()
          hook.frame(1 / frames)
        }
        return hook.heard()
      },
      [scene, FRAMES] as const,
    )
    writeFileSync(`${out}/${scene.name}.wav`, Buffer.from(sound, 'base64'))
  }
} finally {
  await kit.close()
}

const levels = SCENES.map((scene) => measure(scene.name))
for (const { name, loudest, peak } of levels)
  console.log(`${name.padEnd(9)} loudest moment ${loudest.toFixed(1)} LUFS, peak ${peak.toFixed(1)} dBFS`)
const scare = levels.find((level) => level.name === 'caught')
for (const { name, loudest, peak } of levels) {
  assert.ok(peak < -1, `${name} clips at ${peak} dBFS`)
  assert.ok(scare && loudest <= scare.loudest, `${name} is louder than the jump scare`)
}
