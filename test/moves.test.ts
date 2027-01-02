import assert from 'node:assert/strict'
import test from 'node:test'
import { Object3D } from 'three'
import { BONES, MOVE_RATE, PARENT } from '../src/view/bones.ts'
import { moveClips, MOVES, readMove } from '../src/view/moves.ts'

test('every motion at the doors has a unit turn for every bone in every frame', () => {
  for (const name of MOVES) {
    const { times, turns, shifts } = readMove(name)
    assert.ok(times.length > 1.5 * MOVE_RATE && times.length < 4 * MOVE_RATE, `${name} ${times.length}`)
    assert.equal(turns.length, times.length * BONES.length * 4)
    assert.equal(shifts.length, times.length * 3)
    for (let i = 0; i < turns.length; i += 4)
      assert.ok(Math.abs(Math.hypot(...turns.subarray(i, i + 4)) - 1) < 1e-3, `${name} ${i}`)
  }
})

test('no bone jumps between two frames, and the hammering closes its loop', () => {
  for (const name of MOVES) {
    const { times, turns } = readMove(name)
    const turned = (bone: number, a: number, b: number): number => {
      const from = turns.subarray((a * BONES.length + bone) * 4, (a * BONES.length + bone + 1) * 4)
      const dot = from.reduce((sum, value, i) => sum + value * turns[(b * BONES.length + bone) * 4 + i], 0)
      return 2 * Math.acos(Math.min(1, Math.abs(dot)))
    }
    BONES.forEach((bone, b) => {
      for (let f = 1; f < times.length; f++)
        assert.ok(turned(b, f - 1, f) < 0.9, `${name} ${bone} ${f}: ${turned(b, f - 1, f)}`)
      if (name === 'slam') assert.ok(turned(b, 0, times.length - 1) < 0.35, `${bone} ${turned(b, 0, times.length - 1)}`)
    })
  }
})

test('every bone hangs on one that is written before it', () => {
  BONES.forEach((bone, i) => {
    const parent = PARENT[bone]
    if (parent) assert.ok(BONES.indexOf(parent) < i, bone)
  })
})

test('readMove caches unpacked moves and moveClips shares rotation tracks across rigs', () => {
  assert.equal(readMove('slam'), readMove('slam'))
  const makeRig = (y: number): Object3D => {
    const root = new Object3D()
    const hips = new Object3D()
    hips.name = 'Hips'
    hips.position.set(0, y, 0)
    root.add(hips)
    return root
  }
  const first = moveClips(makeRig(0.9))
  const second = moveClips(makeRig(1.1))
  assert.equal(first.length, MOVES.length)
  for (let i = 0; i < first.length; i++) {
    assert.equal(first[i].tracks.length, BONES.length + 1)
    for (let k = 0; k < BONES.length; k++) assert.equal(first[i].tracks[k], second[i].tracks[k])
    assert.notEqual(first[i].tracks[BONES.length], second[i].tracks[BONES.length])
  }
})
