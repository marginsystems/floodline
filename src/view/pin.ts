import {
  CanvasTexture,
  CircleGeometry,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  SRGBColorSpace,
  Vector3,
  type BufferAttribute,
  type BufferGeometry,
  type InterleavedBufferAttribute,
  type Object3D,
} from 'three'

const SIZE = 0.062
const SIDE = -0.1
const RISE = 0.04

let shared: { geometry: CircleGeometry; map: CanvasTexture } | null = null
const depths = new WeakMap<BufferGeometry, number>()
const origin = new Vector3()

function paint(): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const disc = (r: number, color: string | CanvasGradient, x = 64, y = 64): void => {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
    disc(63, '#1a0d05')
    disc(58, '#e8b84a')
    const red = ctx.createRadialGradient(52, 48, 4, 64, 64, 50)
    red.addColorStop(0, '#ff5a48')
    red.addColorStop(0.6, '#e0100c')
    red.addColorStop(1, '#8a0604')
    disc(49, red)
    ctx.fillStyle = '#fff1dc'
    ctx.beginPath()
    ctx.moveTo(30, 64)
    ctx.quadraticCurveTo(64, 30, 98, 64)
    ctx.quadraticCurveTo(64, 98, 30, 64)
    ctx.fill()
    disc(13, '#120404')
  }
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  return map
}

function chestDepth(at: BufferAttribute | InterleavedBufferAttribute, x: number, y: number): number {
  let depth = 0.06
  for (let i = 0; i < at.count; i++)
    if (Math.abs(at.getX(i) - x) < 0.04 && Math.abs(at.getY(i) - y) < 0.04) depth = Math.max(depth, at.getZ(i))
  return depth
}

interface Pin {
  show(level: number): void
  setLayer(layer: number): void
}

export function createPin(scene: Object3D, chest: Object3D, layer: number): Pin {
  shared ??= { geometry: new CircleGeometry(SIZE, 32), map: paint() }
  const material = new MeshBasicMaterial({ map: shared.map, side: DoubleSide })
  const mesh = new Mesh(shared.geometry, material)
  chest.getWorldPosition(origin)
  const y = origin.y + RISE
  let z = origin.z + 0.1
  scene.traverse((node) => {
    if (!(node instanceof Mesh) || !node.name.endsWith('_body')) return
    const geometry = (node as Mesh).geometry
    const cached = depths.get(geometry)
    if (cached !== undefined) {
      z = cached
      return
    }
    z = chestDepth(geometry.getAttribute('position'), SIDE, y)
    depths.set(geometry, z)
  })
  mesh.position.set(SIDE - origin.x, RISE, z - origin.z + 0.018)
  mesh.rotation.y = -0.25
  mesh.layers.set(layer)
  mesh.visible = false
  chest.add(mesh)
  return {
    show(level) {
      mesh.visible = level > 0.01
      material.color.setScalar(0.6 * level)
    },
    setLayer(next) {
      mesh.layers.set(next)
    },
  }
}
