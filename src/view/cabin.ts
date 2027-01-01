import {
  BoxGeometry,
  BufferAttribute,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type BufferGeometry,
  type Material,
} from 'three'
import type { Assets } from './assets.ts'
import type { Vec3 } from './field.ts'
import type { Surfaces } from './surface.ts'

interface Screen {
  ctx: CanvasRenderingContext2D
  map: CanvasTexture
}

interface Cabin {
  group: Group
  set(open: number, shake: number, pressed: number, ready: number, time: number): void
  show(floor: string, arrow: boolean, saved: number, total: number, alarm: boolean): void
}

function screen(width: number, height: number): Screen {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('No 2D canvas')
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 8
  return { ctx, map }
}

function part(parent: Group, geometry: BufferGeometry, material: Material, at: Vec3): Mesh {
  const mesh = new Mesh(geometry, material)
  mesh.position.set(...at)
  parent.add(mesh)
  return mesh
}

function glowing(map: CanvasTexture, gain: number): MeshBasicMaterial {
  return new MeshBasicMaterial({ map, color: new Color(gain, gain, gain) })
}

function notice(): CanvasTexture {
  const { ctx, map } = screen(512, 768)
  ctx.fillStyle = '#cfc6ad'
  ctx.fillRect(0, 0, 512, 768)
  ctx.fillStyle = 'rgba(90,70,40,.18)'
  for (let i = 0; i < 40; i++) ctx.fillRect((i * 97) % 512, (i * 211) % 768, 60 + (i % 7) * 20, 30 + (i % 5) * 40)
  ctx.fillStyle = '#7d1a12'
  ctx.fillRect(0, 0, 512, 110)
  ctx.fillStyle = '#efe6d0'
  ctx.font = 'bold 54px Georgia, serif'
  ctx.textAlign = 'center'
  ctx.fillText('NOTICE', 256, 75)
  ctx.fillStyle = '#231d16'
  ctx.textAlign = 'left'
  ctx.font = 'bold 30px Georgia, serif'
  const lines = [
    'To the night operator.',
    'Let the residents in.',
    'Shut the doors on',
    'anything that:',
    '- changes its shape',
    '- bends or stretches',
    '- has burning eyes',
    '- lies in the water',
    '- has no reflection',
  ]
  lines.forEach((line, i) => ctx.fillText(line, 36, 180 + i * 58))
  map.needsUpdate = true
  return map
}

export function createCabin(assets: Assets, surfaces: Surfaces): Cabin {
  const group = new Group()
  const steel = surfaces.probed(assets.metal, [0, 1.3, 0.5], {
    tint: [1.1, 1.1, 1.08],
    desat: 1,
    rough: 0.8,
    metal: 0.55,
    tiling: [0.5, 0.5],
    bump: 0.25,
    brushed: 0.75,
  })
  const dark = surfaces.probed(assets.metal, [0, 1.3, 0.5], { tint: [0.35, 0.35, 0.35], desat: 1, metal: 0.4 })
  const brass = surfaces.probed(null, [0.85, 1.3, 0.5], { tint: [0.55, 0.4, 0.2], rough: 0.35, metal: 0.8 })
  const plate = surfaces.probed(assets.metal, [0.85, 1.3, 0.5], {
    tint: [0.6, 0.6, 0.6],
    desat: 1,
    metal: 0.5,
    tiling: [0.4, 1],
  })
  const glass = new MeshBasicMaterial({ color: new Color(0.02, 0.03, 0.035), transparent: true, opacity: 0.25 })

  const leaves = [-1, 1].map((side) => {
    const leaf = new Group()
    const w = 0.64
    const h = 2.18
    const d = 0.04
    const hole = { x0: 0.2, x1: 0.42, y0: 1.0, y1: 1.85 }
    const slab = (
      x0: number,
      x1: number,
      y0: number,
      y1: number,
      material: Material = steel.material,
      depth = d,
    ): Mesh => {
      const box = new BoxGeometry(x1 - x0, y1 - y0, depth)
      const cx = side * (x0 + x1) * 0.5
      const cy = (y0 + y1) / 2
      const pos = box.getAttribute('position')
      const local = new Float32Array(pos.count * 2)
      for (let i = 0; i < pos.count; i++) local.set([pos.getX(i) + cx + side * 3, pos.getY(i) + cy], i * 2)
      box.setAttribute('uv1', new BufferAttribute(local, 2))
      return part(leaf, box, material, [cx, cy, 0])
    }
    slab(0, hole.x0, 0, h)
    slab(hole.x1, w, 0, h)
    slab(hole.x0, hole.x1, 0, hole.y0)
    slab(hole.x0, hole.x1, hole.y1, h)
    slab(0, 0.018, 0, h, dark.material, d + 0.006)
    slab(hole.x0 - 0.02, hole.x1 + 0.02, hole.y0 - 0.02, hole.y0, dark.material, d + 0.012)
    slab(hole.x0 - 0.02, hole.x1 + 0.02, hole.y1, hole.y1 + 0.02, dark.material, d + 0.012)
    slab(hole.x0 - 0.02, hole.x0, hole.y0, hole.y1, dark.material, d + 0.012)
    slab(hole.x1, hole.x1 + 0.02, hole.y0, hole.y1, dark.material, d + 0.012)
    slab(0.03, w, 0.1, 0.32, dark.material, d + 0.006)
    slab(hole.x0, hole.x1, hole.y0, hole.y1, glass, 0.005)
    group.add(leaf)
    return { leaf, side }
  })

  const panel = new Group()
  panel.position.set(0.875, 1.42, 0.06)
  group.add(panel)
  part(panel, new BoxGeometry(0.34, 1.0, 0.02), plate.material, [0, 0, 0.01])
  part(panel, new BoxGeometry(0.3, 0.2, 0.02), dark.material, [0, 0.36, 0.025])
  const display = screen(384, 256)
  const displayMat = glowing(display.map, 1.1)
  part(panel, new PlaneGeometry(0.27, 0.18), displayMat, [0, 0.36, 0.036])

  const knob = new CylinderGeometry(0.026, 0.028, 0.016, 24)
  knob.rotateX(Math.PI / 2)
  const lamps: MeshBasicMaterial[] = []
  for (let i = 0; i < 8; i++) {
    const x = i % 2 ? 0.065 : -0.065
    const y = 0.19 - Math.floor(i / 2) * 0.085
    part(panel, knob, brass.material, [x, y, 0.028])
    const lamp = new MeshBasicMaterial({ color: new Color(0.05, 0.03, 0.01) })
    const dot = new CylinderGeometry(0.014, 0.014, 0.004, 16)
    dot.rotateX(Math.PI / 2)
    part(panel, dot, lamp, [x, y, 0.037])
    lamps.push(lamp)
  }

  part(panel, new BoxGeometry(0.3, 0.2, 0.03), dark.material, [0, -0.3, 0.03])
  const label = screen(512, 300)
  label.ctx.fillStyle = '#b3200f'
  label.ctx.fillRect(0, 0, 512, 300)
  label.ctx.fillStyle = '#ffe9d6'
  label.ctx.font = 'bold 120px "Helvetica Neue", Arial, sans-serif'
  label.ctx.textAlign = 'center'
  label.ctx.textBaseline = 'middle'
  label.ctx.fillText('CLOSE', 256, 120)
  label.ctx.beginPath()
  label.ctx.moveTo(150, 210)
  label.ctx.lineTo(230, 245)
  label.ctx.lineTo(150, 280)
  label.ctx.moveTo(362, 210)
  label.ctx.lineTo(282, 245)
  label.ctx.lineTo(362, 280)
  label.ctx.fill()
  label.ctx.fillRect(250, 205, 12, 80)
  label.map.needsUpdate = true
  const face = glowing(label.map, 1)
  const rim = new MeshBasicMaterial({ color: new Color(0.3, 0.03, 0.01) })
  const button = new Mesh(new BoxGeometry(0.25, 0.147, 0.04), [rim, rim, rim, rim, face, rim])
  button.position.set(0, -0.3, 0.06)
  panel.add(button)

  const paper = notice()
  const sheet = surfaces.probed({ ...assets.metal, color: paper, normal: assets.metal.normal }, [-0.88, 1.3, 0.5], {
    rough: 1.4,
    bump: 0.1,
  })
  const note = part(group, new PlaneGeometry(0.26, 0.39), sheet.material, [-0.88, 1.3, 0.075])
  note.rotation.z = 0.04

  let shown = ''
  return {
    group,
    set(open, shake, pressed, ready, time) {
      const eased = open * open * (3 - 2 * open)
      for (const { leaf, side } of leaves) {
        leaf.position.x = side * eased * 0.63 + (Math.random() - 0.5) * shake * 0.02
        leaf.position.z = shake * 0.015 * Math.sin(time * 90 + side)
      }
      button.position.z = 0.06 - pressed * 0.022
      const pulse = 0.3 + ready * (0.45 + 0.12 * Math.sin(time * 4)) + pressed * 1.2
      face.color.setScalar(pulse)
      rim.color.setRGB(0.5 * pulse, 0.05 * pulse, 0.02 * pulse)
    },
    show(floor, arrow, saved, total, alarm) {
      const key = `${floor}${arrow}${saved}${alarm}`
      if (key === shown) return
      shown = key
      const { ctx, map } = display
      ctx.fillStyle = '#0b0604'
      ctx.fillRect(0, 0, 384, 256)
      ctx.fillStyle = alarm ? '#ff3a22' : '#ffa53a'
      ctx.shadowColor = ctx.fillStyle
      ctx.shadowBlur = 18
      ctx.font = 'bold 150px "Courier New", monospace'
      ctx.textAlign = 'right'
      ctx.textBaseline = 'middle'
      ctx.fillText(floor, 350, 105)
      if (arrow) {
        ctx.beginPath()
        ctx.moveTo(50, 80)
        ctx.lineTo(130, 80)
        ctx.lineTo(90, 140)
        ctx.fill()
      }
      ctx.font = 'bold 44px "Courier New", monospace'
      ctx.textAlign = 'center'
      ctx.fillText(`${saved}/${total} SAFE`, 192, 218)
      ctx.shadowBlur = 0
      ctx.fillStyle = 'rgba(0,0,0,.35)'
      for (let y = 0; y < 256; y += 6) ctx.fillRect(0, y, 384, 2)
      map.needsUpdate = true
      const lit = Math.round((saved / Math.max(1, total)) * lamps.length)
      lamps.forEach((lamp, i) => (i < lit ? lamp.color.setRGB(2.4, 1.3, 0.4) : lamp.color.setRGB(0.06, 0.035, 0.015)))
    },
  }
}
