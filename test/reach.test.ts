import assert from 'node:assert/strict'
import test from 'node:test'
import { Object3D, Vector3 } from 'three'
import { palmBelow } from '../src/view/assault.ts'
import { SEAM } from '../src/view/levels.ts'
import { palmTo, type Arm } from '../src/view/reach.ts'

const DOWN = new Vector3(0, -1, 0)

function bone(parent: Object3D, x: number, y: number, z: number): Object3D {
  const node = new Object3D()
  node.position.set(x, y, z)
  parent.add(node)
  return node
}

function hanging(headHeight: number): Arm[] {
  const root = new Object3D()
  root.position.set(0.31, headHeight, -0.25)
  root.rotation.z = Math.PI
  const arms = [true, false].map((left): Arm => {
    const out = left ? 1 : -1
    const shoulder = bone(root, out * 0.17, -0.24, 0)
    const elbow = bone(shoulder, out * 0.02, -0.35, -0.01)
    const hand = bone(elbow, 0, -0.34, 0.03)
    return {
      shoulder,
      elbow,
      hand,
      index: bone(hand, -out * 0.03, -0.09, 0),
      middle: bone(hand, 0, -0.1, 0),
      pinky: bone(hand, out * 0.03, -0.08, 0),
      left,
    }
  })
  root.updateMatrixWorld(true)
  return arms
}

const at = (node: Object3D): Vector3 => node.getWorldPosition(new Vector3())

test('the hands of a figure hanging head down reach the glass with the fingers down', () => {
  for (const arm of hanging(1.44)) {
    const palm = palmBelow(1, arm.left, 1.44, 0)
    const target = new Vector3(palm.x, palm.y, palm.z)
    palmTo(arm, target, 1, DOWN)
    assert.ok(at(arm.hand).distanceTo(target) < 0.02, `${at(arm.hand).distanceTo(target)} m off`)
    assert.ok(at(arm.middle).y < at(arm.hand).y - 0.08)
  }
})

test('no elbow of it goes through the shut door', () => {
  for (let lift = 0; lift <= 1; lift += 0.1) {
    for (const arm of hanging(1.44)) {
      const palm = palmBelow(1, arm.left, 1.44, lift)
      palmTo(arm, new Vector3(palm.x, palm.y, palm.z), 1, DOWN)
      assert.ok(at(arm.elbow).z < SEAM - 0.04, `${lift}: ${at(arm.elbow).z}`)
    }
  }
})
