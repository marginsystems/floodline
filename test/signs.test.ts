import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { TELLS } from '../src/sim/route.ts'
import { SIGNS } from '../src/view/signs.ts'

test('the notice names every sign exactly once', () => {
  for (const tell of TELLS) assert.equal(SIGNS.filter((sign) => sign.tells.includes(tell)).length, 1, tell)
})

test('the notice is never fully transparent at rest, so it is drawn while the game loads', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
  const rest = /^#notice \{([^}]*)\}/m.exec(css)?.[1] ?? ''
  const opacity = Number(/^ {2}opacity: ([\d.]+);/m.exec(rest)?.[1])
  assert.ok(opacity > 0 && opacity <= 0.01, `opacity is ${opacity}`)
})
