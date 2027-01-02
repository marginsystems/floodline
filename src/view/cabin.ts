import {
  BoxGeometry,
  BufferAttribute,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type BufferGeometry,
  type Material,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { wobble } from '../math.ts'
import type { Place } from './assets.ts'
import type { Vec3 } from './field.ts'
import { createGlass, type Glass } from './glass.ts'
import { floorName, LEAF_SLIDE, PANE, roll } from './levels.ts'
import type { Surfaces } from './surface.ts'

interface Screen {
  ctx: CanvasRenderingContext2D
  map: CanvasTexture
}

interface Cabin {
  group: Group
  glass: Glass
  set(open: number, shake: number, pressed: number, ready: number, time: number): void
  show(floor: number, arrow: boolean, saved: number, total: number, alarm: boolean): void
}

function screen(width: number, height: number): Screen {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('No 2D canvas')
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 16
  return { ctx, map }
}

function part(parent: Group, geometry: BufferGeometry, material: Material, at: Vec3, freeze = true): Mesh {
  const mesh = new Mesh(geometry, material)
  mesh.position.set(...at)
  if (freeze) {
    mesh.updateMatrix()
    mesh.matrixAutoUpdate = false
  }
  parent.add(mesh)
  return mesh
}

function merge(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts)
  for (const geometry of parts) geometry.dispose()
  if (!merged) throw Error('Could not merge cabin geometry')
  return merged
}

function glowing(map: CanvasTexture, gain: number): MeshBasicMaterial {
  return new MeshBasicMaterial({ map, color: new Color(gain, gain, gain) })
}

export function createCabin(assets: Place, surfaces: Surfaces): Cabin {
  const group = new Group()
  const steel = surfaces.probed(assets.metal, [0, 1.3, 0.5], {
    tint: [1.1, 1.1, 1.08],
    desat: 1,
    rough: 0.8,
    metal: 0.55,
    tiling: [0.5, 0.5],
    bump: 0.25,
    brushed: 1,
  })
  steel.gain = 0.5
  const dark = surfaces.probed(assets.metal, [0, 1.3, 0.5], {
    tint: [0.3, 0.3, 0.3],
    desat: 1,
    metal: 0.4,
    rough: 0.9,
    bump: 0.3,
  })
  dark.gain = 0.6
  const brass = surfaces.probed(null, [0.85, 1.3, 0.5], { tint: [0.4, 0.29, 0.15], rough: 0.5, metal: 0.8 })
  brass.gain = 0.6
  const plate = surfaces.probed(assets.metal, [0.85, 1.3, 0.5], {
    tint: [0.5, 0.5, 0.5],
    desat: 1,
    metal: 0.5,
    rough: 0.9,
    bump: 0.3,
    tiling: [0.4, 1],
  })
  plate.gain = 0.6
  const glass = createGlass()

  const leaves = [-1, 1].map((side) => {
    const leaf = new Group()
    const w = 0.64
    const h = 2.18
    const d = 0.04
    const hole = PANE
    const steelParts: BufferGeometry[] = []
    const darkParts: BufferGeometry[] = []
    const slab = (x0: number, x1: number, y0: number, y1: number, list: BufferGeometry[], depth = d): void => {
      const box = new BoxGeometry(x1 - x0, y1 - y0, depth)
      const cx = side * (x0 + x1) * 0.5
      const cy = (y0 + y1) / 2
      box.translate(cx, cy, 0)
      const pos = box.getAttribute('position')
      const local = new Float32Array(pos.count * 2)
      for (let i = 0; i < pos.count; i++) local.set([pos.getX(i) + side * 3, pos.getY(i)], i * 2)
      box.setAttribute('uv1', new BufferAttribute(local, 2))
      list.push(box)
    }
    slab(0.024, hole.x0, 0, h, steelParts)
    slab(hole.x1, w, 0, h, steelParts)
    slab(hole.x0, hole.x1, 0, hole.y0, steelParts)
    slab(hole.x0, hole.x1, hole.y1, h, steelParts)
    slab(0, 0.024, 0, h, darkParts, d - 0.008)
    const f = 0.025
    const lip = 0.006
    slab(hole.x0 - f, hole.x1 + f, hole.y0 - f, hole.y0 + lip, darkParts, d + 0.014)
    slab(hole.x0 - f, hole.x1 + f, hole.y1 - lip, hole.y1 + f, darkParts, d + 0.014)
    slab(hole.x0 - f, hole.x0 + lip, hole.y0 + lip, hole.y1 - lip, darkParts, d + 0.014)
    slab(hole.x1 - lip, hole.x1 + f, hole.y0 + lip, hole.y1 - lip, darkParts, d + 0.014)
    slab(0.06, w - 0.06, 0.1, 0.3, darkParts, d + 0.008)
    part(leaf, merge(steelParts), steel.material, [0, 0, 0])
    part(leaf, merge(darkParts), dark.material, [0, 0, 0])
    for (const pane of glass.panes) if (pane.side === side) leaf.add(pane.mesh)
    group.add(leaf)
    return { leaf, side }
  })

  const panel = new Group()
  panel.position.set(0.875, 1.42, 0.06)
  panel.updateMatrix()
  panel.matrixAutoUpdate = false
  group.add(panel)
  part(panel, new RoundedBoxGeometry(0.34, 1.0, 0.024, 2, 0.008), plate.material, [0, 0, 0.012])
  const upperFrame = new RoundedBoxGeometry(0.3, 0.2, 0.02, 2, 0.006)
  upperFrame.translate(0, 0.36, 0.03)
  const lowerFrame = new RoundedBoxGeometry(0.3, 0.2, 0.03, 2, 0.008)
  lowerFrame.translate(0, -0.3, 0.034)
  part(panel, merge([upperFrame, lowerFrame]), dark.material, [0, 0, 0])
  const display = screen(384, 256)
  const displayMat = glowing(display.map, 0.7)
  part(panel, new PlaneGeometry(0.27, 0.18), displayMat, [0, 0.36, 0.043])

  const lampCount = 8
  const knobParts: BufferGeometry[] = []
  const dot = new CylinderGeometry(0.014, 0.014, 0.004, 24)
  dot.rotateX(Math.PI / 2)
  const lampMat = new MeshBasicMaterial({ color: new Color(1, 1, 1) })
  const lamps = new InstancedMesh(dot, lampMat, lampCount)
  const lampMatrix = new Matrix4()
  const lampColor = new Color(0.05, 0.03, 0.01)
  for (let i = 0; i < lampCount; i++) {
    const x = i % 2 ? 0.065 : -0.065
    const y = 0.19 - Math.floor(i / 2) * 0.085
    const knob = new CylinderGeometry(0.026, 0.028, 0.016, 32)
    knob.rotateX(Math.PI / 2)
    knob.translate(x, y, 0.03)
    knobParts.push(knob)
    lampMatrix.makeTranslation(x, y, 0.04)
    lamps.setMatrixAt(i, lampMatrix)
    lamps.setColorAt(i, lampColor)
  }
  part(panel, merge(knobParts), brass.material, [0, 0, 0])
  lamps.instanceMatrix.needsUpdate = true
  if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true
  lamps.updateMatrix()
  lamps.matrixAutoUpdate = false
  panel.add(lamps)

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

  let shown = ''
  return {
    group,
    glass,
    set(open, shake, pressed, ready, time) {
      const eased = open * open * (3 - 2 * open)
      for (const { leaf, side } of leaves) {
        leaf.position.x = side * (eased * LEAF_SLIDE + Math.max(0, wobble(time * 30, side + 2)) * shake * 0.012)
        leaf.position.z = shake * 0.008 * Math.sin(time * 55 + side)
      }
      button.position.z = 0.06 - pressed * 0.022
      const pulse = 0.12 + ready * (0.2 + 0.04 * Math.sin(time * 3)) + pressed * 0.8
      face.color.setScalar(pulse)
      rim.color.setRGB(0.5 * pulse, 0.05 * pulse, 0.02 * pulse)
    },
    show(floor, arrow, saved, total, alarm) {
      const { from, to, share } = roll(floor)
      const turned = Math.round(share * 24) / 24
      const key = `${from}:${turned}${arrow}${saved}${alarm}`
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
      ctx.save()
      ctx.beginPath()
      ctx.rect(140, 20, 244, 165)
      ctx.clip()
      ctx.globalAlpha = 1 - turned
      if (turned < 1) ctx.fillText(floorName(from), 350, 105 - turned * 130)
      ctx.globalAlpha = turned
      if (turned > 0) ctx.fillText(floorName(to), 350, 105 + (1 - turned) * 130)
      ctx.restore()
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
      map.needsUpdate = true
      const lit = Math.round((saved / Math.max(1, total)) * lampCount)
      for (let i = 0; i < lampCount; i++) {
        if (i < lit) lampColor.setRGB(1.1, 0.6, 0.2)
        else lampColor.setRGB(0.03, 0.018, 0.008)
        lamps.setColorAt(i, lampColor)
      }
      if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true
    },
  }
}
