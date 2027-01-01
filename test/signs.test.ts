import assert from 'node:assert/strict'
import test from 'node:test'
import { TELLS } from '../src/sim/route.ts'
import { SIGNS } from '../src/view/signs.ts'

test('the notice names every sign exactly once', () => {
  for (const tell of TELLS) assert.equal(SIGNS.filter((sign) => sign.tells.includes(tell)).length, 1, tell)
})
