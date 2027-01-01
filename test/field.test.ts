import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import sheets from '../src/generated/cast.json' with { type: 'json' }
import { decodeField, emptyCube, readBakeInfo, sampleField, type Grid } from '../src/view/field.ts'
import { isWet, MOST_POOLS, puddleFor } from '../src/view/puddles.ts'

const root = join(import.meta.dirname, '..')
const info = readBakeInfo(JSON.parse(readFileSync(join(root, 'public/bake/bake.json'), 'utf8')))

test('the light field blends between probes and holds at its edges', () => {
  const grid: Grid = { origin: [0, 0, 0], spacing: [1, 1, 1], counts: [2, 1, 1] }
  const values = new Float32Array(36)
  values.fill(2, 18)
  assert.equal(sampleField(grid, values, [0.25, 0, 0], emptyCube())[0], 0.5)
  assert.equal(sampleField(grid, values, [9, 9, 9], emptyCube())[17], 2)
  assert.equal(sampleField(grid, values, [-9, 0, 0], emptyCube())[0], 0)
})

test('the shipped light field is lit along the whole walk', () => {
  const field = decodeField(readFileSync(join(root, 'public/bake/field.bin')), info)
  for (let z = -11; z <= 1; z += 1) {
    const cube = sampleField(field.grid, field.base, [0, 1.3, z], emptyCube())
    assert.ok(
      cube.some((v) => v > 0.001),
      `no base light at z=${z}`,
    )
  }
  const under = sampleField(field.grid, field.hall, [info.lamps[0][0], 1.3, info.lamps[0][2]], emptyCube())
  assert.ok(under[7] > under[10], 'light under a lamp comes from above')
})

test('the bake matches its scripts', () => {
  const folder = join(root, 'tools/bake')
  const hash = createHash('sha256')
  for (const file of readdirSync(folder)
    .filter((name) => /\.(py|sh)$/.test(name))
    .sort())
    hash.update(file).update(readFileSync(join(folder, file)))
  assert.equal(hash.digest('hex'), info.hash, 'run tools/bake/run.sh again')
})

test('every old sprite sheet is still there for comparison', () => {
  for (const name of Object.keys(sheets))
    for (const end of ['', '_shape']) assert.ok(statSync(join(root, `public/cast/${name}${end}.png`)).size > 1000)
})

test('the lobby has a sky, an exit and the same bake as the corridor', () => {
  const lobby = readBakeInfo(JSON.parse(readFileSync(join(root, 'public/lobby/bake.json'), 'utf8')))
  assert.equal(lobby.hash, info.hash, 'run tools/bake/run.sh again')
  assert.ok(lobby.sky && statSync(join(root, 'public/lobby', lobby.sky.file)).size > 100000)
  assert.equal(lobby.lamps.length, 4)
  assert.ok(lobby.exit < -5)
  const field = decodeField(readFileSync(join(root, 'public/lobby/field.bin')), lobby)
  const cube = sampleField(field.grid, field.base, [0, 1.3, -4], emptyCube())
  assert.ok(cube.some((v) => v > 0.001))
})

test('a puddle lies across the walk and leaves the rest of the corridor dry', () => {
  for (let index = 0; index < 20; index++) {
    const pools = puddleFor(index)
    assert.ok(pools.length <= MOST_POOLS)
    for (let z = -4.2; z <= -2.4; z += 0.2)
      for (const x of [-0.25, 0, 0.25]) assert.ok(isWet(x, z, pools), `dry at ${x},${z} on ${index}`)
    assert.ok(!isWet(0, -8, pools) && !isWet(0, -0.5, pools))
  }
  assert.ok(!isWet(0, -3, []))
})
