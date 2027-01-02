import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { lighter } from '../src/phone.ts'
import { readGlb } from '../tools/glb.ts'

const root = resolve(import.meta.dirname, '../public')
const FOLDERS = ['bake', 'lobby', 'people']
const read = (path: string): Buffer => readFileSync(join(root, path))
const inside = (folder: string): string[] => readdirSync(join(root, folder)).map((name) => `${folder}/${name}`)
const copies = FOLDERS.flatMap((folder) => inside(`phone/${folder}`))
const original = (path: string): string => path.replace('phone/', '')
const models = copies.filter((path) => path.endsWith('.glb'))

test('the baked light stays whole, every other picture and model has a lighter copy', () => {
  assert.equal(lighter('bake/light_hall.webp'), 'bake/light_hall.webp')
  assert.equal(lighter('lobby/floor_base.webp'), 'lobby/floor_base.webp')
  assert.equal(lighter('people/nurse.glb'), 'phone/people/nurse.glb')
  const asked = FOLDERS.flatMap(inside).filter((path) => /(?<!_face)\.(?:glb|jpg|webp)$/.test(path))
  assert.ok(asked.length > 30)
  for (const path of asked) assert.ok(existsSync(join(root, lighter(path))), path)
})

test('every copy is lighter than its original', () => {
  for (const path of copies) assert.ok(read(path).length < read(original(path)).length * 0.9, path)
})

test('a lighter model differs only in its pictures', () => {
  assert.equal(models.length, 11)
  for (const path of models) {
    const was = readGlb(read(original(path)))
    const now = readGlb(read(path))
    const pictures = new Set(was.model.images.map((image) => image.bufferView))
    const { bufferViews: before, buffers: _, ...shape } = was.model
    const { bufferViews: after, buffers: __, ...same } = now.model
    assert.deepEqual(same, shape, path)
    before.forEach((view, i) => {
      const moved = { byteOffset: 0, byteLength: 0 }
      assert.deepEqual({ ...after[i], ...moved }, { ...view, ...moved })
      if (!pictures.has(i)) assert.ok(was.cut(i).equals(now.cut(i)), `${path} ${i}`)
    })
  }
})
