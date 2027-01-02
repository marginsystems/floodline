import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BoxGeometry,
  DataTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  Points,
  ShaderMaterial,
  Texture,
  WebGLRenderTarget,
} from 'three'
import { drawnIn, forget, picturesIn, turnsPictures, warm, type Oven } from '../src/view/warm.ts'

class Bitmap {
  closed = false
  width = 512
  height = 256
  close(): void {
    this.closed = true
  }
}
Object.assign(globalThis, { HTMLImageElement: class {}, ImageBitmap: Bitmap })

const picture = (name: string): Texture => {
  const map = new DataTexture(new Uint8Array(4), 1, 1)
  map.name = name
  map.needsUpdate = true
  return map
}
const box = new BoxGeometry()

function floor(): { root: Group; wall: Texture; lamp: Texture } {
  const wall = picture('wall')
  const lamp = picture('lamp')
  const mirror = new WebGLRenderTarget(1, 1).texture
  mirror.needsUpdate = true
  const uniforms = { wall: { value: wall }, mirror: { value: mirror }, damp: { value: 1 }, none: { value: null } }
  const root = new Group()
  const hidden = new Group()
  hidden.visible = false
  hidden.add(new Mesh(box, [new MeshBasicMaterial({ map: lamp }), new MeshBasicMaterial({ map: wall })]))
  root.add(new Mesh(box, new ShaderMaterial({ uniforms })), new Points(box, new MeshBasicMaterial()), hidden)
  return { root, wall, lamp }
}

test('everything that can be drawn is found, also while it is hidden', () => {
  assert.equal(drawnIn([floor().root]).length, 3)
})

test('each picture is found once, without mirrors and empty slots', () => {
  const { root, wall, lamp } = floor()
  assert.deepEqual([...picturesIn([root])], [wall, lamp])
})

test('pictures come first, one per frame, then shaders, then each object', async () => {
  const { root } = floor()
  const log: string[] = []
  const oven: Oven = {
    compile: (object) => {
      log.push(object === root ? 'compile' : 'other')
      return Promise.resolve()
    },
    upload: (map) => log.push(map.name),
    touch: () => log.push('touch'),
    sky: (map) => log.push(`draw ${map.name}`),
  }
  const turn = (): Promise<void> => {
    log.push('-')
    return Promise.resolve()
  }
  await warm([root], picture('sky'), oven, turn)
  assert.equal(log.join(' '), '- sky - draw sky - wall - lamp compile - touch - touch - touch')
})

test('a picture the graphics card holds gives up its copy in memory and keeps its size', () => {
  const image = new Bitmap()
  const map = new Texture(image)
  const shared = map.clone()
  const drawn = picture('drawn')
  const { version } = map
  forget([map, shared, drawn])
  assert.ok(image.closed)
  assert.deepEqual(shared.image, { width: 512, height: 256 })
  assert.equal(map.source.dataReady, false)
  assert.equal(map.version, version)
  assert.equal(drawn.source.dataReady, true)
})

test('turnsPictures caches its probe and reports false without a document', async () => {
  const first = turnsPictures()
  const second = turnsPictures()
  assert.equal(first, second)
  assert.equal(await first, false)
})
