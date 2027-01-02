import {
  BoxGeometry,
  BufferAttribute,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  Vector4,
  type BufferGeometry,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Surface } from './assets.ts'
import type { Vec3 } from './field.ts'
import { DOOR_HALF, PANE, SEAM, type Build } from './levels.ts'
import { COMMON, slot, withLight, type Light, type Uniforms } from './light.ts'
import { MAIN_ONLY } from './optics.ts'
import { SHADING, VERTEX } from './shading.ts'
import { cubeSlots, type Probe } from './surface.ts'

const SHAFT = `
${COMMON}
${SHADING}
varying vec3 vWorld, vNormal;
varying vec2 vUv, vUv1;
uniform sampler2D colorMap, normalMap, armMap, paintMap;
uniform vec3 below[6], above[6];
uniform vec3 tint, finish, bulbColor, bulbAt;
uniform vec4 band, pane;
uniform float spill, bulb, rough2;

float inside2(vec2 p, vec2 reach, float soft){
  vec2 d = abs(p) - reach;
  return 1. - smoothstep(-soft, soft, max(d.x, d.y));
}

void main(){
  vec3 g = normalize(vNormal);
  vec3 albedo = texture2D(colorMap, vUv).rgb;
  albedo = mix(albedo, vec3(luma(albedo)), finish.z) * tint;
  vec3 arm = texture2D(armMap, vUv).rgb;
  vec3 t = texture2D(normalMap, vUv).xyz * 2. - 1.;
  t.xy *= 1.4;
  vec2 w = vWorld.xy;
  float front = smoothstep(.7, .9, g.z) * step(.95, rough2);

  float grime = fbm(vec2(w.x * 2.6, w.y * 1.4) + 3.1);
  float drip = smoothstep(.5, .8, fbm(vec2(w.x * 7., w.y * .9 + 1.3)));
  albedo *= mix(1., (.6 + .8 * grime) * (1. - drip * .4), rough2);

  vec2 m = (w - vec2(-.62, band.z)) / vec2(1.24, band.w);
  if (front > .5 && m.x > 0. && m.x < 1. && m.y > 0. && m.y < 1.) {
    float wear = fbm(w * 14.) * .6 + grime * .4;
    float paint = texture2D(paintMap, m).r * mix(.45, 1., smoothstep(.3, .6, wear));
    albedo = mix(albedo, vec3(.7, .6, .42), paint * .85);
  }

  vec3 n = perturb(g, vWorld, vUv, normalize(t), -1.);
  float rough = steady(n, clamp(arm.g * finish.x, .3, 1.));
  float metal = finish.y;
  vec3 v = normalize(eye - vWorld);
  vec3 f0 = mix(vec3(.04), albedo, metal);
  vec3 body = albedo * (1. - metal * .6);

  float over = max(w.y - band.x, 0.);
  float under = max(band.y - w.y, 0.);
  float beside = max(abs(w.x) - .62, 0.);
  vec3 light = cubeAt(below, n) * (.2 + .8 * exp(-(over + beside) * 4.));
  light += cubeAt(above, n) * (.1 + .9 * exp(-under * 5.)) * step(0., w.y);
  float relief = clamp(1. + dot(n - g, normalize(vec3(.2, 1., .3))) * 1.4, .6, 1.4);
  float ao = arm.r * mix(.55, 1., smoothstep(-.17, -.08, vWorld.z));
  vec3 c = body * light * relief * ao;

  vec3 cab = vWorld + vec3(0., rise, 0.);
  vec3 src = vec3(.1, 2.1, 1.3);
  vec3 d = src - cab;
  vec3 l = normalize(d);
  vec2 through = src.xy + (cab.xy - src.xy) * (src.z / max(src.z - cab.z, 1e-3));
  vec2 mid = (pane.xz + pane.yw) * .5;
  vec2 reach = (pane.yw - pane.xz) * .5;
  float glass = inside2(vec2(abs(through.x), through.y) - mid, reach, .14);
  vec3 warm = vec3(1., .72, .48) * cabinGain * spill * (.3 + .7 * glass) / (1. + dot(d, d) * .3);
  c += warm * (body * max(dot(n, l), 0.) + f0 * spec(n, v, l, rough) * 2.) * ao;

  vec3 e = bulbAt - vWorld;
  float r2 = dot(e, e);
  vec3 k = e * inversesqrt(max(r2, 1e-4));
  vec3 lit = bulbColor * bulb / (1. + r2 * 16.);
  c += lit * (body * max(dot(n, k) * .7 + .3, 0.) + f0 * spec(n, v, k, rough) * 2.) * ao;

  float nv = clamp(dot(n, v), 0., 1.);
  vec3 fres = f0 + (max(vec3(1. - rough), f0) - f0) * pow(1. - nv, 5.);
  c += (light + warm * .4 + lit * .3) * fres * ao * (1. - rough * .6);
  gl_FragColor = vec4(safe(c), 1.);
}`

export interface Stock {
  concrete: Surface
  steel: Surface
}

interface Shaft {
  group: Group
  mark(name: string): void
  shine(below: Probe, above: Probe, live: number, lowest: boolean): void
}

interface Coat {
  surface: Surface
  tint: Vec3
  finish: Vec3
  tile: number
  grime: number
}

const WALL = -0.14
const FACE = SEAM - 0.012
const SLAB = 0.26
const LINTEL = 0.06
const LAMP_X = (PANE.x0 + PANE.x1) / 2
const NUMBER_X = -LAMP_X

function mapped(geometry: BufferGeometry, tile: number): BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry
  const at = flat.getAttribute('position')
  const n = flat.getAttribute('normal')
  const uv = new Float32Array(at.count * 2)
  for (let i = 0; i < at.count; i++) {
    const [nx, ny, nz] = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))]
    const u = nx > nz && nx > ny ? -at.getZ(i) * Math.sign(n.getX(i)) : at.getX(i)
    const v = ny > nz && ny > nx ? at.getZ(i) : -at.getY(i)
    uv.set([u / tile, v / tile], i * 2)
  }
  flat.setAttribute('uv', new BufferAttribute(uv, 2))
  return flat
}

function block(lo: Vec3, hi: Vec3, tile: number): BufferGeometry {
  const box = new BoxGeometry(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])
  box.translate((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2)
  return mapped(box, tile)
}

function pipe(y: number, z: number, radius: number, half: number, tile: number): BufferGeometry {
  const tube = new CylinderGeometry(radius, radius, half * 2, 20, 1, true)
  tube.rotateZ(Math.PI / 2)
  tube.translate(0, y, z)
  return mapped(tube, tile)
}

export function createShaft(build: Build, light: Light, stock: Stock): Shaft {
  const { pitch, open, half, depth } = build
  const group = new Group()
  const slab = pitch - SLAB
  const lintel = open + LINTEL
  const room = slab - lintel
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = Math.round((1024 * room) / 1.24)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('No 2D canvas')
  const paint = new CanvasTexture(canvas)
  paint.anisotropy = 8

  const lampAt = new Vector3(LAMP_X, lintel + room / 2, WALL)
  const bulbAt = new Vector3(LAMP_X - 0.12, lampAt.y, WALL + 0.2)
  const below = cubeSlots()
  const above = cubeSlots()
  const spill = { value: 1 }
  const bulb = { value: 1 }
  const bulbColor = new Color(1, 0.55, 0.22)
  const shared: Uniforms = {
    paintMap: slot(paint),
    below: { value: below },
    above: { value: above },
    bulbColor: { value: bulbColor },
    bulbAt: { value: bulbAt },
    band: { value: new Vector4(open, pitch, lintel, room) },
    pane: { value: new Vector4(PANE.x0, PANE.x1, PANE.y0, PANE.y1) },
    spill,
    bulb,
  }

  const lay = (coat: Coat, parts: (tile: number) => BufferGeometry[]): Mesh => {
    const material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: SHAFT,
      uniforms: withLight(light, {
        ...shared,
        colorMap: slot(coat.surface.color),
        normalMap: slot(coat.surface.normal),
        armMap: slot(coat.surface.arm),
        tint: { value: new Color(...coat.tint) },
        finish: { value: new Vector3(...coat.finish) },
        rough2: { value: coat.grime },
      }),
    })
    const mesh = new Mesh(mergeGeometries(parts(coat.tile)), material)
    mesh.layers.set(MAIN_ONLY)
    mesh.updateMatrix()
    mesh.matrixAutoUpdate = false
    group.add(mesh)
    return mesh
  }

  const back = WALL - 0.012
  const edge = FACE - 0.035
  const side = DOOR_HALF + 0.003
  lay({ surface: stock.concrete, tint: [0.5, 0.49, 0.47], finish: [1, 0, 0.6], tile: 1.8, grime: 1 }, (tile) => [
    block([-half, 0, back], [-side, slab, WALL], tile),
    block([side, 0, back], [half, slab, WALL], tile),
    block([-side, open, back], [side, slab, WALL], tile),
  ])
  const deck: Coat = { surface: stock.concrete, tint: [0.36, 0.35, 0.34], finish: [1, 0, 0.8], tile: 1.3, grime: 0.9 }
  lay(deck, (tile) => [block([-half, slab, -depth], [half, pitch - 0.004, edge], tile)])
  const skirt = lay(deck, (tile) => [block([-half, -1.5, -depth], [half, -0.004, edge], tile)])
  lay({ surface: stock.steel, tint: [0.42, 0.42, 0.44], finish: [0.8, 0.5, 1], tile: 1.5, grime: 0 }, (tile) => {
    const plate = new CylinderGeometry(0.07, 0.08, 0.03, 32)
    plate.rotateX(Math.PI / 2)
    plate.translate(lampAt.x, lampAt.y, WALL + 0.015)
    const parts = [
      block([-0.9, open, back], [0.9, lintel, FACE - 0.015], tile),
      block([-half, pitch - 0.06, edge], [half, pitch - 0.002, SEAM], tile),
      block([-half, slab - 0.015, WALL], [half, slab + 0.035, edge + 0.015], tile),
      pipe(slab + 0.12, edge + 0.012, 0.022, half, tile),
      mapped(plate, tile),
      block([lampAt.x - 0.012, lampAt.y + 0.07, WALL], [lampAt.x + 0.012, slab, WALL + 0.024], tile),
    ]
    for (const s of [-1, 1]) {
      const [a, b] = s < 0 ? [-DOOR_HALF - 0.07, -side] : [side, DOOR_HALF + 0.07]
      parts.push(block([a, 0, back], [b, open, FACE - 0.015], tile))
      for (const x of [0.22, 0.8])
        parts.push(block([s * x - 0.025, slab + 0.08, edge], [s * x + 0.025, slab + 0.16, FACE - 0.004], tile))
    }
    return parts
  })
  const glow = new MeshBasicMaterial({ color: new Color(1, 1, 1) })
  const dome = new SphereGeometry(0.048, 24, 12)
  dome.scale(1, 1, 0.55)
  const lamp = new Mesh(dome, glow)
  lamp.position.set(lampAt.x, lampAt.y, WALL + 0.03)
  lamp.updateMatrix()
  lamp.matrixAutoUpdate = false
  lamp.layers.set(MAIN_ONLY)
  group.add(lamp)
  group.visible = false

  let marked = ''
  return {
    group,
    mark(name) {
      if (name === marked) return
      marked = name
      const scale = canvas.width / 1.24
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.fillStyle = '#fff'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = `900 ${Math.round(canvas.height * 0.82)}px "Arial Black", "Helvetica Neue", Arial, sans-serif`
      ctx.fillText(name, (NUMBER_X + DOOR_HALF) * scale, canvas.height * 0.55, 0.34 * scale)
      paint.needsUpdate = true
    },
    shine(under, over, live, lowest) {
      skirt.visible = lowest
      under([0, 1.5, -1], below, 0.45)
      over([0, 0.6, -1], above, 0.45)
      spill.value = 0.55 * live
      bulb.value = 1.5 * live
      glow.color.copy(bulbColor).multiplyScalar(0.05 + 0.7 * live)
    },
  }
}
