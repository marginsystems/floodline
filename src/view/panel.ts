import {
  AdditiveBlending,
  BufferAttribute,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Camera,
  type CanvasTexture,
  type Material,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { approach, mix } from '../math.ts'
import { FIRST_FLOOR, GROUND_FLOOR } from '../sim/route.ts'
import type { Side } from '../sim/types.ts'
import { GLYPH_SIZE, GLYPHS, type Glyph } from './glyphs.ts'
import { floorName, roll } from './levels.ts'
import { screen } from './screen.ts'
import type { Surfaces } from './surface.ts'

interface PanelState {
  floor: number
  ready: number
  lamp: number
  swapped: boolean
  cabin: number
  dt: number
}

export interface PanelView {
  group: Group
  push(side: Side): void
  hover(side: Side | null): void
  sideAt(camera: Camera, x: number, y: number): Side | null
  update(state: PanelState): void
  show(floor: number, arrow: boolean, saved: number, total: number, alarm: boolean): void
}

interface Cap {
  group: Group
  x: number
  down: number
  flash: number
  lift: number
}

const COLUMNS = 3
const COUNT = FIRST_FLOOR - GROUND_FLOOR + 1
const AT = { x: 0.9, z: 0.06 }
const PLATE = { width: 0.42, top: 1.935, bottom: 0.955, depth: 0.024 }
const DISPLAY_Y = 1.825
const FIRST_ROW = 1.655
const PITCH = { x: 0.122, y: 0.1 }
const RIM = 0.0465
const WELL = 0.0385
const DOORS = { y: 1.06, x: 0.091, width: 0.166, height: 0.126 }
const TRAVEL = 0.011
const RISE = 0.003
const REACH = 0.035
const SIDES: readonly Side[] = ['left', 'right']
const LIT = new Color(1.9, 0.82, 0.17)
const PALE = new Color(0.4, 0.38, 0.34)
const DONE = 0.5
const WARM = new Color(1.45, 1.05, 0.55)
const CELL = 128
const CELLS = 4

const seat = (floor: number): { x: number; y: number } => {
  const order = FIRST_FLOOR - floor
  return {
    x: ((order % COLUMNS) - (COLUMNS - 1) / 2) * PITCH.x,
    y: FIRST_ROW - Math.floor(order / COLUMNS) * PITCH.y,
  }
}
const floors = Array.from({ length: COUNT }, (_, i) => FIRST_FLOOR - i)

function inMetres(geometry: BufferGeometry): BufferGeometry {
  const at = geometry.getAttribute('position')
  const metres = new Float32Array(at.count * 2)
  for (let i = 0; i < at.count; i++) metres.set([at.getX(i) + 7, at.getY(i)], i * 2)
  geometry.setAttribute('uv1', new BufferAttribute(metres, 2))
  return geometry
}

function join(parts: readonly BufferGeometry[]): BufferGeometry {
  return inMetres(mergeGeometries(parts.map((part) => (part.index ? part.toNonIndexed() : part))))
}

function bezel(): BufferGeometry {
  const profile = [
    [RIM, 0],
    [RIM, 0.0065],
    [RIM - 0.0025, 0.0095],
    [WELL + 0.0025, 0.0095],
    [WELL, 0.007],
    [WELL, 0.001],
  ].map(([radius, height]) => new Vector2(radius, height))
  return new LatheGeometry(profile, 40).rotateX(Math.PI / 2)
}

function tiles(size: number, z: number, cellOf: ((floor: number) => number) | null): BufferGeometry {
  const sheets = floors.map((floor) => {
    const tile = new PlaneGeometry(size, size)
    const { x, y } = seat(floor)
    tile.translate(x, y, z)
    if (cellOf) {
      const cell = cellOf(floor)
      const uv = tile.getAttribute('uv')
      for (let i = 0; i < uv.count; i++)
        uv.setXY(i, ((cell % CELLS) + uv.getX(i)) / CELLS, 1 - (Math.floor(cell / CELLS) + 1 - uv.getY(i)) / CELLS)
    }
    return tile
  })
  const merged = mergeGeometries(sheets)
  const color = new BufferAttribute(new Float32Array(COUNT * 4 * 3), 3)
  color.setUsage(DynamicDrawUsage)
  merged.setAttribute('color', color)
  return merged
}

function paintAll(geometry: BufferGeometry, colorOf: (index: number, out: Color) => void): void {
  const color = geometry.getAttribute('color')
  const shade = new Color()
  for (let i = 0; i < COUNT; i++) {
    colorOf(i, shade)
    for (let k = 0; k < 4; k++) color.setXYZ(i * 4 + k, shade.r, shade.g, shade.b)
  }
  color.needsUpdate = true
}

function numerals(): CanvasTexture {
  const { ctx, map } = screen(CELL * CELLS, CELL * CELLS)
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.font = '700 84px "Helvetica Neue", Arial, sans-serif'
  floors.forEach((floor, i) => {
    const x = (i % CELLS) * CELL + CELL / 2
    const y = Math.floor(i / CELLS) * CELL + CELL / 2
    const name = floorName(floor)
    const wide = ctx.measureText(name).width
    ctx.save()
    ctx.translate(x, y + 30)
    ctx.scale(Math.min(1, 92 / wide), 1)
    ctx.fillText(name, 0, 0)
    ctx.restore()
  })
  map.needsUpdate = true
  return map
}

function halo(): CanvasTexture {
  const { ctx, map } = screen(CELL, CELL)
  const middle = CELL / 2
  const glow = ctx.createRadialGradient(middle, middle, 0, middle, middle, middle)
  for (const [at, strength] of [
    [0, 0.07],
    [0.46, 0.1],
    [0.54, 1],
    [0.6, 1],
    [0.66, 0.24],
    [1, 0],
  ])
    glow.addColorStop(at, `rgba(255,255,255,${strength})`)
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, CELL, CELL)
  map.needsUpdate = true
  return map
}

function glyphMap(glyph: Glyph): CanvasTexture {
  const scale = 8
  const edge = 2
  const { ctx, map } = screen((GLYPH_SIZE.width + edge * 2) * scale, (GLYPH_SIZE.height + edge * 2) * scale)
  ctx.scale(scale, scale)
  ctx.translate(edge, edge)
  ctx.fillStyle = '#fff'
  ctx.shadowColor = 'rgba(255,255,255,.55)'
  ctx.shadowBlur = 14
  ctx.fill(new Path2D(GLYPHS[glyph]))
  map.needsUpdate = true
  return map
}

export function createPanel(surfaces: Surfaces): PanelView {
  const group = new Group()
  group.position.set(AT.x, 0, AT.z)
  group.updateMatrix()
  group.matrixAutoUpdate = false
  const centre: [number, number, number] = [AT.x, 1.4, 0.5]
  const plate = surfaces.probed(null, centre, { tint: [0.33, 0.375, 0.42], rough: 0.55, metal: 0.6, brushed: 0.04 })
  const steel = surfaces.probed(null, centre, { tint: [0.52, 0.58, 0.64], rough: 0.42, metal: 0.7, brushed: 0.02 })
  steel.gain = 1.5
  const black = surfaces.probed(null, centre, { tint: [0.028, 0.028, 0.03], rough: 0.35, metal: 0 })

  const add = (parent: Group, geometry: BufferGeometry, material: Material): Mesh => {
    const mesh = new Mesh(geometry, material)
    mesh.matrixAutoUpdate = false
    parent.add(mesh)
    return mesh
  }
  const block = (width: number, height: number, depth: number, x: number, y: number, z: number): BufferGeometry =>
    new RoundedBoxGeometry(width, height, depth, 3, Math.min(0.012, depth / 2.1)).translate(x, y, z)

  const height = PLATE.top - PLATE.bottom
  const middle = (PLATE.top + PLATE.bottom) / 2
  add(group, join([block(PLATE.width, height, PLATE.depth, 0, middle, PLATE.depth / 2)]), plate.material)

  const face = PLATE.depth
  const screws = [-1, 1].flatMap((x) =>
    [PLATE.top - 0.014, PLATE.bottom + 0.014].map((y) =>
      new CylinderGeometry(0.0055, 0.0065, 0.004, 16)
        .rotateX(Math.PI / 2)
        .translate(x * (PLATE.width / 2 - 0.014), y, face + 0.002),
    ),
  )
  const rims = floors.map((floor) => bezel().translate(seat(floor).x, seat(floor).y, face))
  add(group, join([...rims, ...screws]), steel.material)
  const wells = floors.map((floor) =>
    new CircleGeometry(WELL + 0.001, 32).translate(seat(floor).x, seat(floor).y, face + 0.003),
  )
  const hollows = SIDES.map((side) =>
    block(
      DOORS.width + 0.012,
      DOORS.height + 0.012,
      0.006,
      (side === 'left' ? -1 : 1) * DOORS.x,
      DOORS.y,
      face + 0.001,
    ),
  )
  add(group, join([...wells, ...hollows, block(0.382, 0.188, 0.012, 0, DISPLAY_Y, face + 0.004)]), black.material)

  const numbers = tiles(0.078, face + 0.0045, (floor) => FIRST_FLOOR - floor)
  const rings = tiles(0.14, face + 0.0115, null)
  const ink = new MeshBasicMaterial({ map: numerals(), vertexColors: true, transparent: true, depthWrite: false })
  const shine = new MeshBasicMaterial({
    map: halo(),
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  })
  add(group, numbers, ink).renderOrder = 1
  add(group, rings, shine).renderOrder = 2

  const display = screen(384, 180)
  add(
    group,
    new PlaneGeometry(0.364, 0.171).translate(0, DISPLAY_Y, face + 0.0115),
    new MeshBasicMaterial({ map: display.map, color: new Color(0.7, 0.7, 0.7) }),
  )

  const frame = join([block(DOORS.width, DOORS.height, 0.03, 0, 0, 0.012)])
  const lens = join([block(DOORS.width - 0.026, DOORS.height - 0.026, 0.008, 0, 0, 0.0255)])
  const caps = Object.fromEntries(
    SIDES.map((side) => {
      const cap = new Group()
      const x = (side === 'left' ? -1 : 1) * DOORS.x
      cap.position.set(x, DOORS.y, face)
      add(cap, frame, steel.material)
      add(cap, lens, black.material)
      group.add(cap)
      return [side, { group: cap, x, down: 0, flash: 0, lift: 0 }]
    }),
  ) as Record<Side, Cap>
  const sign = new PlaneGeometry(0.13, 0.076).translate(0, 0, 0.0305)
  const signs = (['open', 'shut'] as const).map((glyph) => {
    const lamp = new MeshBasicMaterial({ map: glyphMap(glyph), transparent: true, depthWrite: false })
    const mesh = add(group, sign, lamp)
    mesh.renderOrder = 1
    mesh.matrixAutoUpdate = true
    return { glyph, lamp, mesh }
  })

  const lit = new Float32Array(COUNT)
  const passed = new Float32Array(COUNT).fill(1)
  const painted = new Float32Array(COUNT * 2 + 1).fill(-1)
  const corner = new Vector3()
  let hovered: Side | null = null
  let shown = ''

  const differs = (slot: number, value: number): boolean => {
    if (Math.abs(painted[slot] - value) < 0.005) return false
    painted[slot] = value
    return true
  }
  const paint = (cabin: number): void => {
    const level = mix(0.25, 1, Math.min(1, cabin))
    paintAll(numbers, (i, out) =>
      out
        .copy(PALE)
        .multiplyScalar(passed[i] * level)
        .lerp(LIT, lit[i]),
    )
    paintAll(rings, (i, out) => out.copy(LIT).multiplyScalar(lit[i] * 0.55))
  }

  return {
    group,
    push(side) {
      caps[side].flash = 1
    },
    hover(side) {
      hovered = side
    },
    sideAt(camera, x, y) {
      const hits = SIDES.flatMap((side) => {
        const at = (dx: number, dy: number): Vector3 =>
          corner
            .set(AT.x + caps[side].x + dx, DOORS.y + dy, AT.z + PLATE.depth)
            .project(camera)
            .clone()
        const low = at(-DOORS.width / 2 - REACH, -DOORS.height / 2 - REACH)
        const high = at(DOORS.width / 2 + REACH, DOORS.height / 2 + REACH)
        const inside = low.z < 1 && x > low.x && x < high.x && y > low.y && y < high.y
        return inside ? [{ side, away: Math.abs(x - (low.x + high.x) / 2) }] : []
      })
      return hits.sort((a, b) => a.away - b.away)[0]?.side ?? null
    },
    update({ floor, ready, lamp, swapped, cabin, dt }) {
      let stale = differs(COUNT * 2, cabin)
      for (let i = 0; i < COUNT; i++) {
        lit[i] = approach(lit[i], floors[i] === floor ? 1 : 0, 7, dt)
        passed[i] = approach(passed[i], floors[i] > floor ? DONE : 1, 4, dt)
        if (differs(i, lit[i])) stale = true
        if (differs(COUNT + i, passed[i])) stale = true
      }
      if (stale) paint(cabin)
      for (const side of SIDES) {
        const cap = caps[side]
        cap.flash = approach(cap.flash, 0, 7, dt)
        cap.down = approach(cap.down, cap.flash > 0.35 ? 1 : 0, 32, dt)
        cap.lift = approach(cap.lift, hovered === side ? 1 : 0, 12, dt)
        cap.group.position.z = PLATE.depth - cap.down * TRAVEL + cap.lift * RISE
      }
      const lift = Math.max(caps.left.lift, caps.right.lift)
      for (const { glyph, lamp: bulb, mesh } of signs) {
        const cap = caps[(glyph === 'shut') === swapped ? 'left' : 'right']
        mesh.position.copy(cap.group.position)
        const level = 0.05 + (0.3 + 0.55 * ready + 0.3 * lift) * lamp + 1.3 * cap.flash
        bulb.color.copy(WARM).multiplyScalar(level)
      }
    },
    show(floor, arrow, saved, total, alarm) {
      const { from, to, share } = roll(floor)
      const turned = Math.round(share * 24) / 24
      const key = `${from}:${turned}${arrow}${saved}${alarm}`
      if (key === shown) return
      shown = key
      const { ctx, map } = display
      ctx.fillStyle = '#0b0604'
      ctx.fillRect(0, 0, 384, 180)
      ctx.fillStyle = alarm ? '#ff3a22' : '#ffa53a'
      ctx.shadowColor = ctx.fillStyle
      ctx.shadowBlur = 16
      ctx.font = 'bold 128px "Courier New", monospace'
      ctx.textAlign = 'right'
      ctx.textBaseline = 'middle'
      ctx.save()
      ctx.beginPath()
      ctx.rect(140, 8, 244, 118)
      ctx.clip()
      ctx.globalAlpha = 1 - turned
      if (turned < 1) ctx.fillText(floorName(from), 336, 72 - turned * 110)
      ctx.globalAlpha = turned
      if (turned > 0) ctx.fillText(floorName(to), 336, 72 + (1 - turned) * 110)
      ctx.restore()
      if (arrow) {
        ctx.beginPath()
        ctx.moveTo(56, 44)
        ctx.lineTo(128, 44)
        ctx.lineTo(92, 98)
        ctx.fill()
      }
      ctx.font = 'bold 38px "Courier New", monospace'
      ctx.textAlign = 'center'
      ctx.fillText(`${saved}/${total} SAFE`, 192, 150)
      ctx.shadowBlur = 0
      map.needsUpdate = true
    },
  }
}
