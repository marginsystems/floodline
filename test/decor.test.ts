import assert from 'node:assert/strict'
import test from 'node:test'
import { createWorld } from '../src/sim/world.ts'
import { kindOf, smearFor, styleFor } from '../src/view/decor.ts'

const { length: stops } = createWorld(1).stops

test('neighbouring floors never share a wallpaper', () => {
  for (let i = 0; i < stops - 1; i++) assert.notEqual(styleFor(i, stops), styleFor(i + 1, stops))
})

test('the last stop stays bare and clean', () => {
  assert.equal(styleFor(stops - 1, stops).motif, 0)
  assert.equal(smearFor(stops - 1), null)
})

test('only the sixth and the tenth stop carry a trail', () => {
  const marked = Array.from({ length: stops }, (_, i) => i).filter((i) => smearFor(i))
  assert.deepEqual(marked, [5, 9])
})

test('only walls, panels and doors are decorated', () => {
  assert.deepEqual(['wall_upper', 'wall_lower', 'wood', 'steel', 'lamp_hall'].map(kindOf), [1, 2, 3, 0, 0])
})
