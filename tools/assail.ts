import type { Staging } from '../src/debug.ts'
import { PRY } from '../src/sim/assail.ts'
import { HELD_TIME } from '../src/sim/world.ts'
import { harness } from './harness.ts'

const out = process.argv[2] ?? 'shots/assail'
const only = (process.argv[3] ?? 'snap,pry,scare').split(',')
const [width, height] = (process.argv[4] ?? '793x446').split('x').map(Number)
const casts = (process.argv[5] ?? 'nurse').split(',')
const kit = await harness(out, Number(process.argv[6] ?? 4337))

const SNAPS = [2, 5, 8, 11, 13, 16, 19, 22, 25, 28, 31, 34, 40, 50, 70]
const PRIES = [0.05, 0.2, 0.38, 0.6, 0.84, 1.1, 1.24, 1.5, 1.68, 1.85, 2.1, 2.3, 2.5, 2.56, 2.66]
const SCARES = [4, 7, 9, 12, 18, 27, 32, 42, 58, 68]
const STOPS = (process.argv[7] ?? '4,5,6,7').split(',').map(Number)

const film = async (name: string, staging: Staging, press: boolean, ticks: readonly number[]): Promise<void> => {
  await page.evaluate((s) => {
    window.floodline?.stage(s)
    const world = window.floodline?.world()
    if (world) world.retries = s.stop ?? 0
  }, staging)
  if (press) await page.evaluate(() => window.floodline?.press())
  let now = 0
  for (const tick of ticks) {
    if (tick > now || tick === 0)
      await page.evaluate((s) => window.floodline?.advance(s), (tick - now + (tick ? 0 : 1)) / 60)
    now = tick
    await kit.shot(page, `${name}-${String(tick).padStart(3, '0')}`, 30)
  }
}

const page = await kit.open(width, height)
try {
  for (const cast of casts) {
    const who = cast === 'stalker' ? { alone: true, mood: 'blackout' as const } : { mood: 'calm' as const }
    const tell = cast === 'stalker' ? 'stalker' : 'neck'
    const named = cast === 'stalker' ? {} : { cast: cast as Staging['cast'] }
    if (only.includes('snap')) await film(`${cast}-snap`, { tell, z: -6, ...named, ...who }, true, SNAPS)
    if (only.includes('pry')) {
      const from = Math.round((HELD_TIME + PRY.from) * 60)
      await film(
        `${cast}-pry`,
        { tell, z: -5, ...named, ...who, pry: true },
        true,
        PRIES.map((at) => from + Math.round(at * 60)),
      )
    }
    if (only.includes('scare'))
      for (const stop of STOPS)
        await film(`${cast}-scare${stop}`, { tell, z: -0.36, ...named, ...who, stop }, false, SCARES)
  }
  await kit.sheet(5)
} finally {
  await page.close()
  await kit.close()
}
if (kit.problems.length) process.exitCode = 1
