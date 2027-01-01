import assert from 'node:assert/strict'
import test from 'node:test'
import { createButton } from '../src/input.ts'

test('a tap waits for the next tick and counts once', () => {
  const button = createButton()
  assert.ok(button.press('Space'))
  assert.equal(button.consume(), true)
  assert.equal(button.consume(), false)
})

test('a held key does not press again', () => {
  const button = createButton()
  button.press('Space', true)
  assert.equal(button.consume(), false)
})

test('a held pad button presses once', () => {
  const button = createButton()
  button.pad(true)
  assert.equal(button.consume(), true)
  button.pad(true)
  assert.equal(button.consume(), false)
})

test('losing focus drops a waiting press', () => {
  const button = createButton()
  button.tap()
  button.clear()
  assert.equal(button.consume(), false)
})

test('other keys stay with the browser', () => {
  assert.equal(createButton().press('F5'), false)
})
