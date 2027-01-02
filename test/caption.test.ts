import assert from 'node:assert/strict'
import test from 'node:test'
import { createCaption, SWAP_TIME } from '../src/view/caption.ts'

const line = (text: string, seconds = 2, bad = false): { text: string; seconds: number; bad: boolean } => ({
  text,
  seconds,
  bad,
})

test('a message shows for its whole time and then hides', () => {
  const caption = createCaption()
  caption.say(line('One more floor.'), 10)
  assert.deepEqual([caption.text, caption.shown], ['One more floor.', true])
  caption.tick(11.9)
  assert.equal(caption.shown, true)
  caption.tick(12)
  assert.equal(caption.shown, false)
  assert.equal(caption.text, 'One more floor.', 'the text stays while it fades')
})

test('a message does not run out while the game stands still', () => {
  const caption = createCaption()
  caption.say(line('No way to reach the one behind it.'), 10)
  for (let i = 0; i < 1000; i++) caption.tick(10.5)
  assert.equal(caption.shown, true)
})

test('a new message waits until the old one has faded', () => {
  const caption = createCaption()
  caption.say(line('First'), 10)
  caption.say(line('Second', 2, true), 11)
  assert.deepEqual([caption.text, caption.shown, caption.bad], ['First', false, false])
  caption.tick(11 + SWAP_TIME)
  assert.deepEqual([caption.text, caption.shown, caption.bad], ['Second', true, true])
  caption.tick(12.9 + SWAP_TIME)
  assert.equal(caption.shown, true)
  caption.tick(13 + SWAP_TIME)
  assert.equal(caption.shown, false)
})

test('a message that is still fading is not replaced within one frame either', () => {
  const caption = createCaption()
  caption.say(line('First'), 10)
  caption.hush(11)
  caption.say(line('Second'), 11.1)
  assert.deepEqual([caption.text, caption.shown], ['First', false])
  caption.tick(11 + SWAP_TIME)
  assert.deepEqual([caption.text, caption.shown], ['Second', true])
})

test('hiding a message also drops the one that waits', () => {
  const caption = createCaption()
  caption.say(line('First'), 10)
  caption.say(line('Second'), 11)
  caption.hush(11.1)
  caption.tick(20)
  assert.deepEqual([caption.text, caption.shown], ['First', false])
})

test('a new ride with its clock at zero shows its first message at once', () => {
  const caption = createCaption()
  caption.say(line('Ground floor.'), 300)
  caption.hush(301)
  caption.reset()
  caption.tick(0)
  assert.equal(caption.shown, false)
  caption.say(line('Let the living in.'), 3)
  assert.deepEqual([caption.text, caption.shown], ['Let the living in.', true])
})
