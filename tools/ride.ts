import assert from 'node:assert/strict'
import { harness } from './harness.ts'

const out = process.argv[2] ?? 'shots/ride'
const [width, height] = (process.argv[3] ?? '960x540').split('x').map(Number)
const kit = await harness(out, 4323)

try {
  const page = await kit.open(width, height)
  await page.evaluate(() => window.floodline?.auto(true))
  const floors: number[] = []
  let seconds = 0
  for (let i = 0; i < 40; i++) {
    const state = await page.evaluate(() => {
      const hook = window.floodline
      if (!hook) throw Error('no hook')
      const world = hook.world()
      const from = world.index
      let spent = 0
      const go = (s: number): void => {
        hook.advance(s)
        spent += s
      }
      while (spent < 30 && !(world.index > from && world.phase === 'open') && world.phase !== 'exiting') {
        if (world.phase === 'escaped' || world.phase === 'dead') break
        go(0.25)
      }
      if (world.phase === 'open') {
        for (let k = 0; k < 40 && world.phase === 'open'; k++) {
          const v = world.visitors[0]
          if (v ? v.z > -3.2 || v.shown > 0.9 : world.clock > 2.5) break
          go(0.1)
        }
        go(0.2)
      }
      return {
        spent,
        phase: world.phase,
        floor: world.floor,
        what: world.visitors.map((v) => `${v.cast}:${v.tell}`).join(' ') || 'empty',
        mood: world.stops[world.index]?.mood ?? '',
      }
    })
    seconds += state.spent
    console.log(state.floor, state.phase, state.mood, state.what)
    if (state.phase === 'exiting' || state.phase === 'escaped' || state.phase === 'dead') break
    floors.push(state.floor)
    await kit.shot(page, `floor-${String(state.floor).padStart(2, '0')}`, 100)
  }
  floors.forEach((floor, i) => i && assert.equal(floor, floors[i - 1] - 1))
  await page.evaluate(() => window.floodline?.advance(4))
  await kit.shot(page, 'exit', 300)
  await page.evaluate(() => window.floodline?.advance(12))
  await kit.shot(page, 'end', 3000)
  const end = await page.evaluate(() => {
    const world = window.floodline?.world()
    return { phase: world?.phase, saved: world?.saved.length, savable: world?.savable, total: world?.total }
  })
  console.log(JSON.stringify(end), `${seconds.toFixed(0)} s of play`)
  console.log(await page.textContent('#tally'))
  assert.equal(end.phase, 'escaped')
  assert.equal(end.saved, end.savable)
  await kit.sheet()
} finally {
  await kit.close()
}
if (kit.problems.length) process.exitCode = 1
