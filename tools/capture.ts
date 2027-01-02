import type { Page } from 'playwright-core'
import type { Staging } from '../src/debug.ts'
import { FIRST_FLOOR, GROUND_FLOOR, inWater, LUNGE_AT, PEOPLE, TELLS } from '../src/sim/route.ts'
import { SNAG, SNAG_AT, TRAVEL_TIME } from '../src/sim/descent.ts'
import { FLICK } from '../src/sim/panel.ts'
import type { Mood } from '../src/sim/types.ts'
import { advance, harness, until } from './harness.ts'

const out = process.argv[2] ?? 'shots'
const only = (process.argv[3] ?? 'all').split(',')
const [width, height] = (process.argv[4] ?? '1280x720').split('x').map(Number)
const query = process.argv[5] ?? ''
const wants = (part: string): boolean => only.includes('all') || only.includes(part)

const kit = await harness(out)
const shot = (page: Page, name: string, wait?: number): Promise<Buffer> => kit.shot(page, name, wait)
const stage = (page: Page, staging: Staging): Promise<void> => page.evaluate((s) => window.floodline?.stage(s), staging)
const pose = async (page: Page, name: string, staging: Staging, wait = 600): Promise<void> => {
  await stage(page, staging)
  await shot(page, name, wait)
}

const halt = async (page: Page, name: string, moments: readonly number[]): Promise<void> => {
  let clock = await page.evaluate(() => {
    const hook = window.floodline
    if (!hook) throw Error('no hook')
    hook.skip(5, true)
    hook.world().snag = 5
    return hook.world().clock
  })
  for (const since of moments) {
    await advance(page, SNAG_AT + since - clock)
    clock = SNAG_AT + since
    await shot(page, `${name}-${Math.round(since * 100)}`, 60)
  }
}

try {
  const page = await kit.open(width, height, query)
  if (wants('flow')) {
    await shot(page, 'title')
    await page.evaluate(() => window.floodline?.press())
    await advance(page, 0.8 + TRAVEL_TIME / 2)
    await shot(page, 'travel')
    await until(page, 'opening', 0.5)
    await shot(page, 'opening')
    await advance(page, 0.8)
    await shot(page, 'silhouette')
    await advance(page, 2.2)
    await shot(page, 'approach')
    await advance(page, 3.6)
    await shot(page, 'boarding')
  }
  if (wants('snag')) {
    const { drop, gone, resume } = SNAG
    await halt(page, 'snag', [
      ...[-0.1, 0.1, 0.5, 1.1, 2],
      ...[0.02, 0.07, 0.12, 0.2, 0.3, 0.45, 0.6, 0.75, 0.9].map((after) => drop + after),
      gone + 0.1,
      resume + 0.4,
      resume + 0.9,
    ])
  }
  if (wants('panel')) {
    await pose(page, 'panel-floor', { tell: 'none', z: -4, cast: 'courier', mood: 'calm', stop: 4 })
    await stage(page, { tell: 'neck', z: -6, cast: 'guard', mood: 'calm', stop: 6, swap: true })
    await page.evaluate(() => {
      const hook = window.floodline
      if (!hook) return
      for (let i = 0; i < 600 && hook.world().panel.flick < 0; i++) hook.advance(1 / 60)
    })
    for (const since of [0, FLICK.dark, FLICK.lit]) {
      const flick = await page.evaluate(() => window.floodline?.world().panel.flick ?? 0)
      await advance(page, since - flick)
      await shot(page, `panel-swap-${Math.round(since * 100)}`, 60)
    }
    await advance(page, 0.3)
    await page.evaluate(() => window.floodline?.press('right'))
    await advance(page, 0.07)
    await shot(page, 'panel-wrong-press', 60)
    await until(page, 'caught', 0.4)
    await shot(page, 'panel-caught', 60)
    await until(page, 'dead', 0.5)
    await shot(page, 'panel-lesson', 1500)
    await stage(page, { tell: 'eyes', z: -3, cast: 'clerk', mood: 'calm', stop: 7 })
    await page.evaluate(() => window.floodline?.press('right'))
    await advance(page, 0.07)
    await shot(page, 'panel-press', 60)
    await until(page, 'travel', 0.15)
    await shot(page, 'panel-next', 60)
  }
  if (wants('descent')) {
    const ride = async (name: string, shares: readonly number[]): Promise<void> => {
      await until(page, 'travel')
      for (const share of shares) {
        const clock = await page.evaluate(() => window.floodline?.world().clock ?? 0)
        await advance(page, share * TRAVEL_TIME - clock)
        await shot(page, `${name}-${Math.round(share * 100)}`, 150)
      }
    }
    await stage(page, { tell: 'eyes', z: -2.2, cast: 'clerk', mood: 'calm', stop: 1, puddle: true })
    await page.evaluate(() => window.floodline?.press())
    await ride('descent', [0, 0.15, 0.3, 0.4, 0.5, 0.6, 0.7, 0.85, 0.99])
    await until(page, 'opening')
    await shot(page, 'descent-landed', 150)
    await advance(page, 0.5)
    await shot(page, 'descent-open', 150)
    await stage(page, { tell: 'none', z: -5, cast: 'nurse', mood: 'cold', stop: FIRST_FLOOR - GROUND_FLOOR - 1 })
    await page.evaluate(() => window.floodline?.press())
    await ride('ground', [0.3, 0.5, 0.7, 0.9])
    await until(page, 'exiting', 0.8)
    await shot(page, 'ground-open', 150)
    await advance(page, 1.5)
    await shot(page, 'ground-out', 150)
  }
  if (only.includes('quick')) {
    await pose(page, 'q-far', { tell: 'none', z: -7.5, cast: 'clerk', mood: 'calm' })
    await pose(page, 'q-human', { tell: 'none', z: -3.5, cast: 'clerk', mood: 'calm' })
    await pose(page, 'q-eyes', { tell: 'eyes', z: -3, cast: 'nurse', mood: 'calm' })
    await pose(page, 'q-mirror', { tell: 'mirror', z: -4, cast: 'guard', mood: 'cold' })
  }
  if (only.includes('cover')) {
    await page.evaluate(() => window.floodline?.toggle('grain', false))
    await pose(page, 'cover-a', { tell: 'mirror', z: -3.6, cast: 'clerk', mood: 'calm', stop: 0 })
    await pose(page, 'cover-b', { tell: 'neck', revealAt: -4, z: -2.8, cast: 'clerk', mood: 'calm', stop: 0 })
    await pose(page, 'cover-c', { tell: 'none', z: -3, cast: 'elder', mood: 'calm', stop: 0 })
    await pose(page, 'cover-d', { tell: 'stalker', z: -2.6 })
  }
  if (wants('cast')) {
    for (const cast of PEOPLE) await pose(page, `cast-${cast}`, { tell: 'none', z: -2.6, cast, mood: 'calm' }, 200)
  }
  if (only.includes('faces')) {
    for (const cast of [...PEOPLE, 'stalker' as const]) {
      const alone = cast === 'stalker'
      const who = alone ? { tell: 'stalker' as const, alone } : { tell: 'pin' as const, cast }
      await stage(page, { ...who, z: -2.2, mood: 'calm', stop: 6 })
      await page.evaluate(() => window.floodline?.press())
      await until(page, 'shut')
      await advance(page, 1.2)
      await shot(page, `glass-${cast}`, 60)
      await stage(page, { ...who, z: -0.4, mood: 'calm', stop: 6 })
      await until(page, 'caught')
      await advance(page, 0.5)
      await shot(page, `bite-${cast}`, 60)
    }
  }
  if (wants('moods')) {
    const moods: Mood[] = ['calm', 'cold', 'alarm', 'dark', 'blackout']
    for (const mood of moods) await pose(page, `mood-${mood}`, { tell: 'none', z: -4, cast: 'lady', mood }, 300)
  }
  if (wants('tells')) {
    for (const [i, tell] of TELLS.entries()) {
      const cast = PEOPLE[(i * 3 + 1) % PEOPLE.length]
      const puddle = inWater(tell)
      await pose(page, tell, { tell, z: -3.6, cast, mood: 'calm', stop: 6, puddle }, 300)
      await pose(page, `${tell}-plain`, { tell: 'none', z: -3.6, cast, mood: 'calm', stop: 6, puddle }, 300)
    }
    await pose(page, 'lunge', { tell: 'eyes', z: LUNGE_AT + 0.5, cast: 'clerk', mood: 'calm' }, 300)
    await pose(page, 'chase', { tell: 'stalker', z: -1.8 }, 300)
    await page.evaluate(() => window.floodline?.press())
    await advance(page, 0.15)
    await shot(page, 'closing', 200)
    await advance(page, 1.6)
    await shot(page, 'pound', 200)
    await stage(page, { tell: 'none', z: -1.6, cast: 'nurse', mood: 'calm' })
    await page.evaluate(() => window.floodline?.press())
    await advance(page, 1.5)
    await shot(page, 'knock', 600)
    await stage(page, { tell: 'eyes', z: -0.4, cast: 'clerk', mood: 'calm' })
    await advance(page, 0.6)
    await shot(page, 'caught', 200)
    await advance(page, 2)
    await shot(page, 'dead', 2200)
  }
  if (wants('layers')) {
    await pose(page, 'layers-all', { tell: 'none', z: -3.5, cast: 'guard', mood: 'calm' })
    for (const layer of ['baked', 'probes', 'mirror', 'live', 'smooth'] as const) {
      await page.evaluate((l) => window.floodline?.toggle(l, false), layer)
      await pose(page, `no-${layer}`, { tell: 'none', z: -3.5, cast: 'guard', mood: 'calm' }, 200)
      await page.evaluate((l) => window.floodline?.toggle(l, true), layer)
    }
  }
  if (wants('polish')) {
    await stage(page, { tell: 'eyes', z: -3, cast: 'clerk', mood: 'calm', stop: 1 })
    await page.evaluate(() => {
      const hook = window.floodline
      if (!hook) return
      hook.world().streak = 3
      hook.press()
      hook.advance(0.5)
    })
    await shot(page, 'awards', 700)
    await stage(page, { tell: 'none', z: -6.1, cast: 'elder', mood: 'calm', pause: 1.5 })
    await advance(page, 0.7)
    await shot(page, 'hesitate', 700)
    await page.evaluate(() => {
      const hook = window.floodline
      if (!hook) return
      hook.skip(hook.world().stops.findIndex((stop) => stop.visitors.length === 3))
      for (let i = 0; i < 300 && (hook.world().visitors[0]?.z ?? -9) < -2; i++) hook.advance(0.05)
    })
    await shot(page, 'group', 700)
    await page.evaluate(() => {
      const hook = window.floodline
      if (!hook) return
      const world = hook.world()
      hook.skip(
        world.stops.findIndex(
          ({ visitors }) => visitors.length > 1 && visitors[0].tell !== 'none' && visitors[0].tell !== 'stalker',
        ),
      )
      for (let i = 0; i < 300 && (world.visitors[0]?.z ?? -9) < -3; i++) hook.advance(0.05)
    })
    await shot(page, 'mimic-first', 700)
    await page.evaluate(() => window.floodline?.press())
    await until(page, 'shut', 0.6)
    await shot(page, 'stranded', 900)
    await stage(page, { tell: 'stalker', z: -9.5, stop: FIRST_FLOOR - GROUND_FLOOR - 1 })
    await page.evaluate(() => {
      const hook = window.floodline
      if (!hook) return
      for (let i = 0; i < 200 && (hook.world().visitors[0]?.z ?? 0) < -5; i++) hook.advance(0.05)
    })
    await shot(page, 'glance', 700)
    await advance(page, 1)
    await shot(page, 'chase-near', 300)
    await stage(page, { tell: 'stalker', z: -6, alone: true, running: true, mood: 'blackout' })
    await shot(page, 'ambush', 300)
    await page.evaluate(() => window.floodline?.strike())
    await advance(page, 0.2)
    await shot(page, 'ambush-flash', 300)
    await pose(page, 'blackout', { tell: 'none', z: -4, cast: 'clerk', mood: 'blackout' }, 300)
    await stage(page, { tell: 'none', z: -4, cast: 'guard', mood: 'calm' })
    await page.evaluate(() =>
      window.floodline?.angle({
        from: [0.7, 0.7, 1.4],
        to: [0.7, 0.7, 1.4],
        look: [0, 0.1, 0],
        fov: 45,
        seconds: 1,
        follow: 'ride',
      }),
    )
    await advance(page, 0.1)
    await shot(page, 'feet', 200)
    await page.evaluate(() => window.floodline?.angle(null))
  }
  if (wants('end')) {
    await page.evaluate(() => window.floodline?.finish(9))
    await until(page, 'exiting', 2)
    await shot(page, 'exit-1', 600)
    await advance(page, 2)
    await shot(page, 'exit-2', 300)
    await advance(page, 2.5)
    await shot(page, 'exit-3', 300)
    await advance(page, 8)
    await shot(page, 'escaped', 3000)
  }
  console.log(JSON.stringify(await page.evaluate(() => window.floodline?.report())))
  await page.close()
  if (wants('snag')) {
    const { drop, resume } = SNAG
    const phone = await kit.open(390, 844, query, 1, true)
    await halt(phone, 'snag-phone', [0.5, drop + 0.2, drop + 0.45, drop + 0.7, resume + 0.5])
    await phone.close()
  }
  if (wants('phone')) {
    const phone = await kit.open(390, 844, query)
    await shot(phone, 'phone-title')
    await pose(phone, 'phone-play', { tell: 'eyes', z: -3.2, mood: 'calm' })
    await pose(phone, 'phone-saved', { tell: 'none', z: -0.2, cast: 'nurse', mood: 'calm' })
    await until(phone, 'travel', TRAVEL_TIME * 0.45)
    await shot(phone, 'phone-descent', 200)
    await phone.evaluate(() => window.floodline?.finish(9))
    await advance(phone, 16)
    await shot(phone, 'phone-end', 3000)
    await phone.close()
  }
  await kit.sheet()
} finally {
  await kit.close()
}
if (kit.problems.length) process.exitCode = 1
