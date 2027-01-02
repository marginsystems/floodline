import assert from 'node:assert/strict'
import test from 'node:test'
import { createButton } from '../src/input.ts'

test('a tap waits for the next tick and counts once', () => {
  const button = createButton()
  assert.ok(button.press('Space'))
  assert.equal(button.consume(), 'right')
  assert.equal(button.consume(), null)
})

test('the keys of each hand press the button on that side', () => {
  const button = createButton()
  for (const code of ['Space', 'Enter', 'KeyE', 'KeyD', 'ArrowRight']) {
    button.press(code)
    assert.equal(button.consume(), 'right', code)
  }
  for (const code of ['KeyA', 'KeyQ', 'ArrowLeft']) {
    button.press(code)
    assert.equal(button.consume(), 'left', code)
  }
})

test('a held key does not press again', () => {
  const button = createButton()
  button.press('Space', true)
  assert.equal(button.consume(), null)
})

test('a held pad button presses once', () => {
  const button = createButton()
  button.pad('left')
  assert.equal(button.consume(), 'left')
  button.pad('left')
  assert.equal(button.consume(), null)
  button.pad('right')
  assert.equal(button.consume(), 'right')
})

test('losing focus drops a waiting press', () => {
  const button = createButton()
  button.tap()
  button.clear()
  assert.equal(button.consume(), null)
})

test('other keys stay with the browser', () => {
  assert.equal(createButton().press('F5'), false)
})
