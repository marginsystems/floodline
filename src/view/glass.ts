import {
  CanvasTexture,
  Mesh,
  NoColorSpace,
  PlaneGeometry,
  ShaderMaterial,
  Vector4,
  type IUniform,
  type Texture,
} from 'three'
import { hash } from '../math.ts'
import type { Contact } from './assault.ts'
import { onPane } from './assault.ts'
import { PRINT_BASE, printPixels } from './handprint.ts'
import { PANE } from './levels.ts'

const WIDE = PANE.x1 - PANE.x0
const TALL = PANE.y1 - PANE.y0
const DENSITY = 760
const FADE = { same: 0.12, next: 0.6 }
const DRIP_TIME = 2.6
const DRIP_STEP = 1 / 24

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`

const FRAG = `
varying vec2 vUv;
uniform sampler2D marks;
uniform vec4 breath;
uniform float gain;
void main(){
  vec3 m = texture2D(marks, vUv).rgb;
  vec2 p = (vUv - breath.xy) * vec2(${WIDE.toFixed(3)}, ${TALL.toFixed(3)}) / .15;
  float fog = breath.w * exp(-dot(p, p)) * .5;
  float blood = smoothstep(.04, .3, m.r);
  float crack = m.g;
  vec3 c = vec3(.002, .003, .0035);
  float a = .1;
  c = mix(c, vec3(.1, .11, .115) * gain, fog);
  a = mix(a, 1., fog);
  vec3 stain = mix(vec3(.25, .011, .008), vec3(.06, .003, .003), smoothstep(.25, .95, m.r)) * (.12 + .5 * gain);
  float cover = blood * mix(.62, .96, smoothstep(.2, .7, m.r));
  c = mix(c, stain, cover);
  a = mix(a, 1., cover);
  c = mix(c, vec3(.5, .56, .6) * (.1 + .5 * gain), crack * .55);
  a = mix(a, 1., crack * .55);
  gl_FragColor = vec4(c, a);
}`

interface Panes extends Record<string, IUniform> {
  marks: { value: Texture }
  breath: { value: Vector4 }
  gain: { value: number }
}

function glassMaterial(marks: Texture): { material: ShaderMaterial; uniforms: Panes } {
  const uniforms: Panes = { marks: { value: marks }, breath: { value: new Vector4() }, gain: { value: 1 } }
  const material = new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  })
  return { material, uniforms }
}

interface Drip {
  x: number
  y: number
  length: number
  width: number
  age: number
}

interface Pane {
  mesh: Mesh
  ctx: CanvasRenderingContext2D
  map: CanvasTexture
  uniforms: Panes
  drips: Drip[]
  wait: number
  fog: number
  last: number
}

interface Touch {
  x: number
  y: number
  blood: number
}

export interface Glass {
  panes: { mesh: Mesh; side: number }[]
  touch(contacts: readonly Contact[], sliding: boolean): Contact | undefined
  crack(side: number, x: number, y: number): void
  breathe(side: number, x: number, y: number, amount: number): void
  update(dt: number, gain: number): void
  wipe(): void
  warmStamp(): boolean
}

const STAMP_SEEDS = [3, 16, 29] as const

export function createGlass(): Glass {
  let marked = 0
  const held = new Map<number, Touch>()
  const seen = new Set<number>()
  const roll = (n: number): number => hash(marked * 7.3 + n * 1.7, 41)
  const stamps: (HTMLCanvasElement | null)[] = STAMP_SEEDS.map(() => null)
  const buildStamp = (index: number): HTMLCanvasElement => {
    const existing = stamps[index]
    if (existing) return existing
    const canvas = document.createElement('canvas')
    const pixels = printPixels(DENSITY, STAMP_SEEDS[index])
    canvas.width = pixels.width
    canvas.height = pixels.height
    canvas.getContext('2d')?.putImageData(pixels, 0, 0)
    stamps[index] = canvas
    return canvas
  }

  const panes = new Map(
    [-1, 1].map((side): [number, Pane] => {
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(WIDE * DENSITY)
      canvas.height = Math.round(TALL * DENSITY)
      const ctx = canvas.getContext('2d')
      if (!ctx) throw Error('No 2D canvas')
      const map = new CanvasTexture(canvas)
      map.colorSpace = NoColorSpace
      map.anisotropy = 8
      const { material, uniforms } = glassMaterial(map)
      const mesh = new Mesh(new PlaneGeometry(WIDE, TALL), material)
      mesh.position.set((side * (PANE.x0 + PANE.x1)) / 2, (PANE.y0 + PANE.y1) / 2, 0)
      mesh.updateMatrix()
      mesh.matrixAutoUpdate = false
      mesh.renderOrder = 7
      const pane: Pane = { mesh, ctx, map, uniforms, drips: [], wait: 0, fog: 0, last: 0 }
      clear(pane)
      return [side, pane]
    }),
  )

  function clear(pane: Pane): void {
    const { ctx, map } = pane
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    ctx.globalCompositeOperation = 'lighter'
    ctx.lineCap = ctx.lineJoin = 'round'
    pane.drips = []
    pane.wait = 0
    pane.fog = 0
    map.needsUpdate = true
  }

  const at = (x: number, y: number): [Pane, number, number] | null => {
    const side = x < 0 ? -1 : 1
    const pane = panes.get(side)
    if (!pane) return null
    const from = side < 0 ? -PANE.x1 : PANE.x0
    return [pane, (x - from) * DENSITY, (PANE.y1 - y) * DENSITY]
  }

  const line = (
    ctx: CanvasRenderingContext2D,
    points: readonly [number, number][],
    width: number,
    level: number,
  ): void => {
    ctx.globalCompositeOperation = 'lighten'
    ctx.strokeStyle = `rgba(${Math.round(255 * level)},0,0,1)`
    ctx.lineWidth = width
    ctx.beginPath()
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    ctx.stroke()
    ctx.globalCompositeOperation = 'lighter'
  }

  const print = (contact: Contact): void => {
    const spot = at(contact.x, contact.y)
    if (!spot) return
    const [pane, x, y] = spot
    const { ctx } = pane
    marked++
    ctx.save()
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = `rgba(0,0,0,${contact.key === pane.last ? FADE.same : FADE.next})`
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    ctx.restore()
    pane.last = contact.key
    const stamp = buildStamp(marked % stamps.length)
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate((contact.left ? 0.14 : -0.14) + (roll(1) - 0.5) * 0.2 + (contact.down ? Math.PI : 0))
    ctx.globalCompositeOperation = 'lighten'
    ctx.scale(contact.left ? -1 : 1, 1)
    ctx.drawImage(stamp, -stamp.width / 2, -stamp.height * PRINT_BASE)
    ctx.restore()
    for (let i = 0; i < 3; i++)
      pane.drips.push({
        x: x + (roll(i + 20) - 0.5) * 0.07 * DENSITY,
        y: y + 0.03 * DENSITY,
        length: (0.05 + roll(i + 30) * 0.22) * DENSITY,
        width: (0.0035 + roll(i + 40) * 0.0035) * DENSITY,
        age: -roll(i + 50) * 0.5,
      })
    pane.map.needsUpdate = true
  }

  const smear = (contact: Contact, from: Touch): void => {
    const spot = at(contact.x, contact.y)
    const start = at(from.x, from.y)
    if (!spot || !start || spot[0] !== start[0]) return
    const [pane, x1, y1] = spot
    const [, x0, y0] = start
    for (let i = -3; i <= 3; i++) {
      const off = (i * 0.0125 + 0.004 * (hash(i, 3) - 0.5)) * DENSITY
      const level = (0.16 + 0.34 * hash(i + contact.key, 5)) * from.blood
      line(
        pane.ctx,
        [
          [x0 + off, y0],
          [x1 + off, y1],
        ],
        (0.007 + 0.009 * hash(i, 9)) * DENSITY,
        level,
      )
    }
    from.blood *= Math.exp((-Math.abs(y1 - y0) / DENSITY) * 1.7)
    pane.map.needsUpdate = true
  }

  return {
    panes: [...panes].map(([side, { mesh }]) => ({ mesh, side })),
    touch(contacts, sliding) {
      let struck: Contact | undefined
      seen.clear()
      for (const contact of contacts) {
        if (!onPane(contact.x, contact.y)) continue
        const id = contact.key * 2 + (contact.left ? 1 : 0)
        seen.add(id)
        const last = held.get(id)
        if (!last) {
          print(contact)
          held.set(id, { x: contact.x, y: contact.y, blood: 1 })
          struck ??= contact
        } else if (sliding && Math.hypot(contact.x - last.x, contact.y - last.y) > 0.006) {
          smear(contact, last)
          last.x = contact.x
          last.y = contact.y
        }
      }
      for (const id of held.keys()) if (!seen.has(id)) held.delete(id)
      return struck
    },
    crack(side, x, y) {
      const spot = at(x || side * 0.01, y)
      if (!spot) return
      const [{ ctx, map }, cx, cy] = spot
      marked++
      const rays = 6 + Math.floor(roll(1) * 3)
      const ends: [number, number][] = []
      for (let i = 0; i < rays; i++) {
        let angle = ((i + roll(i) * 0.7) / rays) * Math.PI * 2
        let px = cx
        let py = cy
        const length = (0.03 + roll(i + 60) ** 2 * 0.34) * DENSITY
        for (let k = 0; k < 6; k++) {
          const nx = px + (Math.cos(angle) * length) / 6
          const ny = py + (Math.sin(angle) * length) / 6
          ctx.strokeStyle = `rgba(0,255,0,${(0.3 + 0.5 * roll(i * 3 + k + 200)) * (1 - k / 8)})`
          ctx.lineWidth = 1.3 * (1 - k / 9)
          ctx.beginPath()
          ctx.moveTo(px, py)
          ctx.lineTo(nx, ny)
          ctx.stroke()
          px = nx
          py = ny
          angle += (roll(i * 7 + k) - 0.5) * 1.1
          if (k === 1) ends.push([px, py])
        }
      }
      ends.forEach(([ax, ay], i) => {
        if (roll(i + 90) < 0.35) return
        const [bx, by] = ends[(i + 1) % ends.length]
        ctx.strokeStyle = 'rgba(0,255,0,.3)'
        ctx.lineWidth = 0.9
        ctx.beginPath()
        ctx.moveTo(ax, ay)
        ctx.lineTo(bx, by)
        ctx.stroke()
      })
      map.needsUpdate = true
    },
    breathe(side, x, y, amount) {
      const pane = panes.get(side)
      if (!pane) return
      pane.fog = Math.max(pane.fog, amount)
      const from = side < 0 ? -PANE.x1 : PANE.x0
      pane.uniforms.breath.value.set((x - from) / WIDE, (y - PANE.y0) / TALL, 0, pane.fog)
    },
    update(dt, gain) {
      for (const pane of panes.values()) {
        pane.fog *= Math.exp(-dt * 1.1)
        pane.uniforms.breath.value.w = pane.fog
        pane.uniforms.gain.value = gain
        if (!pane.drips.length) continue
        pane.wait += dt
        if (pane.wait < DRIP_STEP) continue
        pane.wait -= DRIP_STEP
        for (const drip of pane.drips) {
          const before = Math.max(0, drip.age)
          drip.age += DRIP_STEP
          if (drip.age <= 0) continue
          const run = (t: number): number => drip.length * (1 - (1 - Math.min(1, t / DRIP_TIME)) ** 2)
          line(
            pane.ctx,
            [
              [drip.x, drip.y + run(before)],
              [drip.x, drip.y + run(drip.age) + 0.3],
            ],
            drip.width,
            0.34,
          )
        }
        pane.drips = pane.drips.filter((drip) => drip.age < DRIP_TIME)
        pane.map.needsUpdate = true
      }
    },
    wipe() {
      held.clear()
      marked = 0
      for (const pane of panes.values()) clear(pane)
    },
    warmStamp() {
      const next = stamps.findIndex((stamp) => stamp === null)
      if (next < 0) return false
      buildStamp(next)
      return next + 1 < stamps.length
    },
  }
}
