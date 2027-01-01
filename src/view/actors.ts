import { Group, type PerspectiveCamera } from 'three'
import { isMonster } from '../sim/route.ts'
import type { Cast, Visitor, World } from '../sim/types.ts'
import type { Sprite } from './assets.ts'
import type { Light } from './light.ts'
import { MAIN_ONLY, MIRROR_ONLY } from './optics.ts'
import { createFigure, type Figure } from './sprite.ts'
import type { Probe, Shared } from './surface.ts'

const HEIGHT: Readonly<Record<Cast, number>> = {
  nurse: 1.68,
  clerk: 1.78,
  granny: 1.56,
  guard: 1.8,
  coat: 1.66,
  worker: 1.82,
  stalker: 2.15,
}

interface Pair {
  seen: Figure
  mirrored: Figure
  id: number
}

interface Actors {
  group: Group
  place(world: World, blend: number, camera: PerspectiveCamera, lit: number): void
  nearest: number
}

const clamp = (x: number): number => Math.min(1, Math.max(0, x))
const ease = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const jitter = (t: number, seed: number): number => {
  const v = Math.sin(Math.floor(t) * 12.9898 + seed * 78.233) * 43758.5453
  return v - Math.floor(v)
}

export function createActors(cast: Map<Cast, Sprite>, light: Light, probe: Probe, shadows: Shared): Actors {
  const group = new Group()
  const pairs: Pair[] = [0, 1].map(() => {
    const seen = createFigure(light)
    const mirrored = createFigure(light)
    seen.mesh.layers.set(MAIN_ONLY)
    mirrored.mesh.layers.set(MIRROR_ONLY)
    group.add(seen.mesh, mirrored.mesh)
    return { seen, mirrored, id: -1 }
  })

  const pose = (figure: Figure, v: Visitor, x: number, z: number, t: number, lit: number, mirror: boolean): void => {
    const moving = v.state === 'walking' || v.state === 'boarding' || (v.state === 'barred' && isMonster(v))
    const gait = v.stride * Math.PI
    const frame = Math.floor(v.stride) % 2
    const shown = v.shown
    const side = v.id % 2 ? 1 : -1
    let turn = 0
    let tilt = 0
    let stretch = 0
    let glitch = 0
    let eyes = 0
    let alpha = ease(0, 0.5, v.age)
    let amp = moving ? (v.running ? 1.6 : 1) : 0
    let lift = 0
    let grow = 1
    let dark = 1 - ease(-6.6, -5.4, z) * lit
    let glow = 0
    const snap = shown > 0 ? ease(0, 0.35, shown) : 0
    const burst = shown > 0 && shown < 1 ? 1 - shown : 0

    switch (v.tell) {
      case 'twist':
        turn = shown
        glitch = burst
        glow = 0.15 * shown
        break
      case 'neck':
        tilt = side * (0.95 * snap + 0.1 * snap * Math.sin(t * 23) * (jitter(t * 6, v.id) > 0.6 ? 1 : 0))
        tilt += side * 0.3 * ease(-8.5, -7, z)
        glitch = burst * 0.5
        break
      case 'stretch':
        stretch = 0.3 * ease(-8.8, -7, z) + 1 * ease(0, 1, shown)
        amp *= 1 - 0.7 * shown
        grow = 1 + 0.06 * shown
        break
      case 'eyes': {
        eyes = Math.max(0.6 * ease(-8.8, -8, z), shown)
        const blink = shown > 0 && jitter(t * 9, v.id) > 0.72
        turn = blink ? 1 : 0
        glitch = blink ? 0.5 : burst * 0.6
        dark = Math.max(dark, shown * 0.55)
        if (blink) eyes = 0
        break
      }
      case 'mirror':
        if (mirror) {
          turn = 1
          grow = 1.3
          glow = 0.5
          dark *= 0.3
        } else glitch = burst * 0.2
        break
      case 'hollow':
        if (mirror) alpha = 0
        lift = 0.05 * shown + 0.015 * Math.sin(t * 3) * shown
        amp *= 1 - shown
        break
      case 'stalker':
        dark = Math.max(dark * 0.8, 0.35)
        eyes = 0.8
        glitch = jitter(t * 10, v.id) > 0.8 ? 0.5 : 0
        break
      case 'none':
        break
    }
    if (v.state === 'barred' && isMonster(v)) {
      turn = 1
      eyes = 0
      tilt = stretch = 0
    }
    if (v.state === 'boarding') alpha *= 1 - ease(0.3, 0.9, z)

    const used = turn > 0.5 ? 2 : frame
    const { width, height } = figure.size(HEIGHT[v.cast] * grow, used)
    if (used === 2 && turn < 1) figure.size(HEIGHT[v.cast] * grow, frame)
    const bob = Math.abs(Math.cos(gait)) * 0.025 * amp
    figure.mesh.position.set(x, bob + lift - 0.01, z)
    figure.mesh.rotation.set(0, 0, Math.sin(gait) * 0.018 * amp)
    figure.body.set(frame, gait, amp, figure.body.w)
    figure.warp.set(tilt, stretch, glitch, v.tell === 'stalker' || v.tell === 'hollow' ? 1 : 0)
    figure.look.set(dark * 0.96, glow, turn, alpha)
    const boost = mirror ? (v.tell === 'mirror' ? 0.6 : 0.12) : 0
    figure.extra.set(mirror ? 2 : 1.25, boost, mirror ? 1.5 : 0.8, eyes)
    figure.rim.setRGB(0.08, 0.11, 0.16).multiplyScalar(0.2 + dark * 1.5)
    if (v.tell === 'stalker') figure.glow.setRGB(0.8, 0.9, 1)
    else if (v.tell === 'mirror') figure.glow.setRGB(1, 0.2, 0.12)
    else figure.glow.setRGB(1, 0.12, 0.05)
    probe([x, 1.3, z], figure.cube)
    figure.mesh.visible = alpha > 0.02
    if (!mirror) {
      const i = pairs.findIndex((pair) => pair.seen === figure)
      light.casters.value[i].set(x, z, height, alpha * (v.tell === 'hollow' ? 1 - shown : 1))
      light.casterShape.value[i].set(width, used, 0, 0)
    }
  }

  const actors: Actors = {
    group,
    nearest: 8,
    place(world, blend, camera, lit) {
      const t = light.time.value
      const live = world.visitors.filter((v) => v.state === 'walking' || v.state === 'boarding' || v.state === 'barred')
      actors.nearest = 8
      pairs.forEach((pair, i) => {
        const v = world.killer ? (i === 0 ? world.killer : undefined) : live[i]
        const sprite = v && cast.get(v.cast)
        light.casters.value[i].w = 0
        if (!v || !sprite) {
          pair.seen.mesh.visible = pair.mirrored.mesh.visible = false
          return
        }
        if (pair.id !== v.id) {
          pair.id = v.id
          pair.seen.wear(sprite)
          pair.mirrored.wear((v.tell === 'mirror' && cast.get('stalker')) || sprite)
        }
        const target = i === 0 ? shadows.shadowA : shadows.shadowB
        target.value = sprite.color
        if (world.killer) {
          const k = ease(0, 0.22, world.clock)
          const f = pair.seen
          const tall = HEIGHT[v.cast] * 1.1
          f.size(tall, 2)
          const faceY = f.head.y * tall * sprite.scale[2]
          const faceX = (f.head.x - 0.5) * f.mesh.scale.x
          const shake = 0.03 * (1 - k * 0.5)
          const near = camera.position.z - 0.62 - 0.1 * Math.sin(world.clock * 9)
          f.mesh.position.set(
            v.x + (camera.position.x - faceX - v.x) * k + (jitter(t * 30, 1) - 0.5) * shake,
            (camera.position.y - faceY - 0.05) * k + (jitter(t * 30, 2) - 0.5) * shake,
            v.z + (near - v.z) * k,
          )
          f.mesh.rotation.set(0, 0, (jitter(t * 20, 3) - 0.5) * 0.12)
          f.body.set(2, 0, 0, f.body.w)
          f.warp.set(0, 0, 0.12 + 0.5 * (1 - k), 1)
          f.look.set(0, 0.3, 1, 1)
          f.extra.set(1, 0.25 + 0.3 * jitter(t * 24, 4), 1, 0)
          f.glow.setRGB(1, 0.1, 0.05)
          probe([0, 1.4, 1], f.cube)
          f.mesh.visible = true
          pair.mirrored.mesh.visible = false
          actors.nearest = 0.7
          return
        }
        const x = v.lastX + (v.x - v.lastX) * blend
        const z = v.lastZ + (v.z - v.lastZ) * blend
        pose(pair.seen, v, x, z, t, lit, false)
        pose(pair.mirrored, v, x, z, t, lit, true)
        if (v.state === 'walking') actors.nearest = Math.min(actors.nearest, camera.position.z - z)
      })
    },
  }
  return actors
}
