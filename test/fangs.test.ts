import assert from 'node:assert/strict'
import test from 'node:test'
import { Bone, BufferGeometry, Float32BufferAttribute, MeshBasicMaterial, Skeleton, SkinnedMesh, Vector3 } from 'three'
import { PEOPLE } from '../src/sim/route.ts'
import type { Cast } from '../src/sim/types.ts'
import { createFangs } from '../src/view/fangs.ts'
import { GLOW_FRONT, MASKS } from '../src/view/mask.ts'

const OPEN = 0.05
const HALF_EYE = 0.011
const TILTED = 0.6

function skull(): SkinnedMesh {
  const place: number[] = []
  const uv: number[] = []
  const scream: number[] = []
  for (const lower of [false, true])
    for (let i = 0; i < 24; i++) {
      const x = ((i % 12) / 11 - 0.5) * 0.05
      const y = lower ? 0.018 : 0.026
      place.push(x, y + (i < 12 ? 0 : 0.008) * (lower ? -1 : 1), 0.11 - x * x * 20)
      uv.push(lower ? 0.03 : 0.1, 0.8)
      scream.push(0, lower ? -OPEN : 0, 0)
    }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(place, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  const still = new Float32BufferAttribute(scream.length, 3)
  geometry.morphAttributes.position = [still, new Float32BufferAttribute(scream, 3)]
  const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial())
  const bones = ['Head', 'Jaw'].map((name) => Object.assign(new Bone(), { name }))
  mesh.bind(new Skeleton(bones))
  return mesh
}

test('no two monsters share a face', () => {
  const cast: Cast[] = [...PEOPLE, 'stalker']
  assert.equal(new Set(cast.map((who) => JSON.stringify(MASKS[who].bite))).size, cast.length)
  assert.equal(new Set(cast.map((who) => JSON.stringify(MASKS[who].head))).size, cast.length)
  assert.deepEqual(MASKS.clerk.eyes, [0, 0])
})

test('the glow stays on the eye when the head turns close to the lens', () => {
  assert.ok(GLOW_FRONT * Math.sin(TILTED) < HALF_EYE)
})

test('teeth stay behind the lips of a shut mouth and fill an open one', () => {
  const { bite } = MASKS.nurse
  assert.ok(bite)
  const { geometry } = createFangs(skull(), bite, new MeshBasicMaterial())
  const rest = geometry.getAttribute('position')
  const scream = geometry.morphAttributes.position?.[0]
  assert.ok(scream)
  const from = new Vector3()
  const to = new Vector3()
  const tips = { upper: 1, lower: -1 }
  for (let i = 0; i < rest.count; i++) {
    from.fromBufferAttribute(rest, i)
    to.fromBufferAttribute(scream, i).add(from)
    assert.ok(from.z < 0.108)
    assert.ok(from.y > 0.005 && from.y < 0.045)
    if (geometry.getAttribute('skinIndex').getX(i) === 0) tips.upper = Math.min(tips.upper, to.y)
    else tips.lower = Math.max(tips.lower, to.y)
  }
  assert.ok(tips.upper < 0.016, `upper teeth end at ${tips.upper}`)
  assert.ok(tips.lower > 0.018 - OPEN + 0.008, `lower teeth end at ${tips.lower}`)
  assert.ok(tips.lower < tips.upper)
})
