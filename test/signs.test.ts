import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { TELLS } from '../src/sim/route.ts'
import { SIGNS } from '../src/view/signs.ts'

const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
const FULL_NOTICE = 290
const TWO_LINES = 94

function rule(selector: string, property: string): number {
  const body = new RegExp(`^${selector} \\{([^}]*)\\}`, 'm').exec(css)?.[1] ?? ''
  return Number(new RegExp(`^ {2}${property}: ([\\d.]+)`, 'm').exec(body)?.[1])
}

test('the notice names every sign exactly once', () => {
  for (const tell of TELLS) assert.equal(SIGNS.filter((sign) => sign.tells.includes(tell)).length, 1, tell)
})

test('the notice is never fully transparent at rest, so it is drawn while the game loads', () => {
  const opacity = rule('#notice', 'opacity')
  assert.ok(opacity > 0 && opacity <= 0.01, `opacity is ${opacity}`)
})

test('only a window too low for the notice above a spoken line gets the tight notice', () => {
  const needed = rule('#notice', 'top') + FULL_NOTICE + TWO_LINES + rule('#voice', 'bottom')
  const tight = Number(/^@media \(min-width: 701px\) and \(max-height: (\d+)px\) \{$/m.exec(css)?.[1])
  assert.ok(tight >= needed, `the tight notice starts at ${tight} px, the full one needs ${needed} px`)
  assert.equal(tight, 580, 'the tight notice is documented to stop at 580 px high')
})
