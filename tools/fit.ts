import type { Page } from 'playwright-core'
import { seek } from '../src/debug.ts'
import { PEOPLE } from '../src/sim/route.ts'
import { createWorld } from '../src/sim/world.ts'
import { lineFor, type Moment } from '../src/view/lines.ts'
import { harness, settle, until } from './harness.ts'

interface Size {
  width: number
  height: number
}

interface Speech {
  who: string
  text: string
}

interface Look {
  parts: readonly string[]
  lines: readonly Speech[]
  hints: readonly string[]
}

interface Scene extends Look {
  name: string
  prepare(page: Page): Promise<void>
}

const MOUSE: readonly Size[] = [
  { width: 793, height: 446 },
  { width: 857, height: 482 },
  { width: 966, height: 543 },
  { width: 1083, height: 609 },
  { width: 1920, height: 1080 },
]
const TOUCH: readonly Size[] = [
  { width: 390, height: 620 },
  { width: 360, height: 560 },
  { width: 844, height: 340 },
]
const MOMENTS: readonly Moment[] = ['call', 'doubt', 'flee', 'thanks', 'plea', 'unmasked']
const CARD = ['#card > *', '#mute']
const PLAY = ['#hud', '#descent', '#notice', '#hint', '#voice .line', '#awards', '#doors', '#mute']

function speeches(): Speech[] {
  const world = createWorld(1)
  seek(world, 0)
  const found = new Map<string, Speech>()
  for (const cast of PEOPLE)
    for (const moment of MOMENTS)
      for (let id = 0; id < 40; id++) {
        const line = lineFor(world, { ...world.visitors[0], cast, id }, moment)
        if (line) found.set(`${line.who}: ${line.text}`, line)
      }
  return [...found.values()]
}

function clashes({ parts, lines, hints }: Look): string[] {
  const found = new Map<string, number>()
  const report = (problem: string, size: number): void => {
    found.set(problem, Math.max(found.get(problem) ?? 0, Math.round(size)))
  }
  const line = document.querySelector('#voice .line:not(.gone)')
  const who = line?.querySelector('.label')
  const said = line?.querySelector('.said')
  const hint = document.querySelector<HTMLElement>('#hint')
  const inspect = (): void => {
    const shown = parts.flatMap((part) =>
      [...document.querySelectorAll(part)].flatMap((element) => {
        const box = element.getBoundingClientRect()
        if (box.width < 1 || box.height < 1 || Number(getComputedStyle(element).opacity) < 0.1) return []
        return [{ part, name: element.id || element.className, box }]
      }),
    )
    for (const [i, { part, name, box }] of shown.entries()) {
      const out = Math.max(-box.left, -box.top, box.right - innerWidth, box.bottom - innerHeight)
      if (out > 1) report(`${name} leaves the window`, out)
      for (const other of shown.slice(i + 1)) {
        if (other.part === part) continue
        const wide = Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left)
        const high = Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top)
        if (wide > 1 && high > 1) report(`${name} and ${other.name} overlap`, Math.min(wide, high))
      }
    }
  }
  const was = [who?.textContent, said?.textContent, hint?.className] as const
  const message = hint?.textContent ?? ''
  if (hint && hints.length) {
    hint.style.transition = 'none'
    hint.classList.add('shown')
  }
  for (let i = 0; i < Math.max(1, lines.length, hints.length); i++) {
    if (who && lines.length) who.textContent = lines[i % lines.length].who
    if (said && lines.length) said.textContent = lines[i % lines.length].text
    if (hint && hints.length) hint.textContent = hints[i % hints.length]
    inspect()
  }
  if (who) who.textContent = was[0] ?? ''
  if (said) said.textContent = was[1] ?? ''
  if (hint) {
    hint.textContent = message
    hint.className = was[2] ?? ''
    hint.style.transition = ''
  }
  return [...found].map(([problem, size]) => `${problem} by ${size} px`)
}

const hints = [...new Set(createWorld(1).stops.map((stop) => stop.hint))].filter(Boolean)
const SCENES: readonly Scene[] = [
  { name: 'title', parts: CARD, lines: [], hints: [], prepare: () => Promise.resolve() },
  {
    name: 'speaking',
    parts: PLAY,
    lines: speeches(),
    hints,
    async prepare(page) {
      await page.evaluate(() => {
        const hook = window.floodline
        if (!hook) return
        hook.skip(1)
        for (let i = 0; i < 400 && (hook.world().visitors[0]?.z ?? -9) < -5; i++) hook.advance(0.05)
      })
    },
  },
  {
    name: 'kept-out',
    parts: PLAY,
    lines: speeches(),
    hints: [],
    async prepare(page) {
      await page.evaluate(() => {
        const hook = window.floodline
        if (!hook) return
        const { stops } = hook.world()
        hook.skip(
          stops.findLastIndex(({ visitors }) => visitors.length === 3 && visitors[0].tell === 'none'),
          true,
        )
        const before = hook.world().saved.length
        for (let i = 0; i < 800 && hook.world().saved.length <= before; i++) hook.advance(0.05)
        hook.press()
      })
      await until(page, 'shut', 0.3)
    },
  },
  {
    name: 'dead',
    parts: CARD,
    lines: [],
    hints: [],
    async prepare(page) {
      await page.evaluate(() =>
        window.floodline?.stage({ tell: 'neck', z: -0.4, cast: 'clerk', mood: 'calm', stop: 12, played: true }),
      )
      await until(page, 'dead', 3)
    },
  },
  {
    name: 'tricked',
    parts: CARD,
    lines: [],
    hints: [],
    async prepare(page) {
      await page.evaluate(() => {
        const hook = window.floodline
        hook?.stage({ tell: 'neck', z: -2.5, cast: 'clerk', mood: 'calm', stop: 12, played: true, swap: true })
        hook?.press('right')
      })
      await until(page, 'dead', 3)
    },
  },
  {
    name: 'results',
    parts: CARD,
    lines: [],
    hints: [],
    async prepare(page) {
      await page.evaluate(() => window.floodline?.finish(99))
      await until(page, 'escaped', 4)
    },
  },
]

const kit = await harness(process.argv[2] ?? 'shots/fit')
let failures = 0
try {
  for (const [sizes, touch] of [
    [MOUSE, false],
    [TOUCH, true],
  ] as const) {
    const page = await kit.open(sizes[0].width, sizes[0].height, '', 1, touch)
    for (const scene of SCENES) {
      await scene.prepare(page)
      for (const size of sizes) {
        await page.setViewportSize(size)
        await settle(page)
        await page.evaluate(() => window.floodline?.frame(0))
        await kit.shot(page, `${scene.name}-${size.width}x${size.height}`, 750)
        const { parts, lines, hints: messages } = scene
        const problems = await page.evaluate(clashes, { parts, lines, hints: messages })
        failures += problems.length
        for (const problem of problems) console.log(`  ${problem}`)
      }
    }
    await page.close()
  }
  await kit.sheet(4)
} finally {
  await kit.close()
}
console.log(failures ? `${failures} problems` : 'everything fits')
if (failures || kit.problems.length) process.exitCode = 1
