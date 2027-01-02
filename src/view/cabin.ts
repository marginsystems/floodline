import { BoxGeometry, BufferAttribute, Group, Mesh, type BufferGeometry, type Material } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { wobble } from '../math.ts'
import type { Place } from './assets.ts'
import { createGlass, type Glass } from './glass.ts'
import { LEAF_SLIDE, PANE } from './levels.ts'
import { createPanel, type PanelView } from './panel.ts'
import type { Surfaces } from './surface.ts'

interface Cabin {
  group: Group
  glass: Glass
  panel: PanelView
  set(open: number, shake: number, time: number): void
}

function fix(parent: Group, parts: BufferGeometry[], material: Material): void {
  const mesh = new Mesh(merge(parts), material)
  mesh.matrixAutoUpdate = false
  parent.add(mesh)
}

function merge(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts)
  for (const geometry of parts) geometry.dispose()
  if (!merged) throw Error('Could not merge cabin geometry')
  return merged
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
    fix(leaf, steelParts, steel.material)
    fix(leaf, darkParts, dark.material)
    for (const pane of glass.panes) if (pane.side === side) leaf.add(pane.mesh)
    group.add(leaf)
    return { leaf, side }
  })

  const panel = createPanel(surfaces)
  group.add(panel.group)

  return {
    group,
    glass,
    panel,
    set(open, shake, time) {
      const eased = open * open * (3 - 2 * open)
      for (const { leaf, side } of leaves) {
        leaf.position.x = side * (eased * LEAF_SLIDE + Math.max(0, wobble(time * 30, side + 2)) * shake * 0.012)
        leaf.position.z = shake * 0.008 * Math.sin(time * 55 + side)
      }
    },
  }
}
