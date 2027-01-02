import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  Mesh,
  PlaneGeometry,
  Points,
  ShaderMaterial,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { BakeInfo } from './field.ts'
import { COMMON, withLight, type Light, type Uniforms } from './light.ts'
import { MAIN_ONLY } from './optics.ts'

const VERT = `
uniform float rise;
varying vec3 vWorld, vNormal;
varying vec2 vUv;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.);
  vWorld = w.xyz - vec3(0., rise, 0.); vUv = uv;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`

const SHAFT = `
${COMMON}
varying vec3 vWorld, vNormal;
varying vec2 vUv;
void main(){
  vec3 v = normalize(eye - vWorld);
  float soft = pow(clamp(abs(dot(normalize(vNormal), v)), 1e-4, 1.), 3.);
  float y = clamp(vUv.y, 1e-4, 1.);
  float fall = pow(y, mix(1.8, 3.4, gloom)) * (1. - smoothstep(.9, 1., y));
  float dust = .7 + .6 * noise(vec2(vWorld.x * 2. + vWorld.z * 1.5, vWorld.y * 1.5 - time * .12));
  vec3 c = hallTint * lampColor * lampGain(vWorld.z) * soft * fall * dust * mix(.03, .022, gloom);
  gl_FragColor = vec4(safe(c), 1.);
}`

const MIST = `
${COMMON}
varying vec3 vWorld, vNormal;
varying vec2 vUv;
void main(){
  vec2 p = vWorld.xy;
  float n = fbm(vec2(p.x * 1.1 + time * .06 + vWorld.z, p.y * 1.6 - time * .02));
  float low = exp(-p.y * 1.8) * smoothstep(0., .4, p.y) * (1. - smoothstep(.7, 1.5, p.y)) * (1. - smoothstep(.4, 1.25, abs(p.x)));
  float a = smoothstep(.3, .85, n) * low * smoothstep(1.5, 4., length(vWorld - eye));
  vec3 c = ((fogColor * baseTint * 2. * baseGain + hallTint * lampGain(vWorld.z) * .08) * dusk(vWorld) + stormLight(vWorld) * .5) * a * .25;
  gl_FragColor = vec4(safe(c), 1.);
}`

const RAYS = `
${COMMON}
uniform vec3 rayColor;
varying vec3 vWorld, vNormal;
varying vec2 vUv;
void main(){
  float along = pow(clamp(vUv.y, 1e-4, 1.), 2.);
  float across = smoothstep(0., .4, vUv.x) * (1. - smoothstep(.6, 1., vUv.x));
  float n = .7 + .6 * noise(vec2(vUv.x * 5., vUv.y * 2. + time * .08));
  vec3 c = rayColor * baseTint * (baseGain * .045 * (1. - gloom) + flash * .35) * along * across * n;
  gl_FragColor = vec4(safe(c), 1.);
}`

const MOTE_VERT = `
${COMMON}
attribute vec4 seed;
uniform float scale;
varying float vAlpha;
varying vec3 vColor;
varying float vKind;
void main(){
  vec3 p = position;
  vKind = seed.w;
  float size;
  if (seed.w > 1.5) {
    float age = time - seed.z;
    p += vec3(seed.x, 1.3 + fract(seed.x * 7.) * .8, seed.y) * age;
    p.y -= 4.9 * age * age;
    vAlpha = (age > 0. && p.y > 0.) ? .5 : 0.;
    size = .018;
  } else if (seed.w > .5) {
    float t = fract(time * seed.x + seed.y) / seed.x;
    p.y = 2.7 - 4.9 * t * t;
    vAlpha = step(0., p.y) * .35 * step(seed.w, 1.1);
    size = .14;
  } else {
    p += vec3(sin(time * .3 + seed.x * 40.), sin(time * .21 + seed.y * 30.) * .6, cos(time * .25 + seed.z * 20.)) * .25;
    vAlpha = .16 + .1 * sin(time + seed.z * 50.);
    size = .01;
  }
  vColor = (vec3(.6, .6, .62) * .2 * baseGain + hallTint * lampColor * lampGain(p.z) * scallop(p) * .8) * dusk(p) + stormLight(p);
  vec4 mv = viewMatrix * vec4(p + vec3(0., rise, 0.), 1.);
  float px = size * scale / max(-mv.z, .1);
  vAlpha *= min(1., px / 2.5);
  gl_PointSize = clamp(px, 2.5, 64.);
  gl_Position = projectionMatrix * mv;
}`

const MOTE_FRAG = `
varying float vAlpha;
varying vec3 vColor;
varying float vKind;
void main(){
  vec2 d = gl_PointCoord - .5;
  float a = vKind > .5 && vKind < 1.5
    ? (1. - smoothstep(0., .1, abs(d.x))) * (1. - smoothstep(0., .5, abs(d.y)))
    : 1. - smoothstep(0., .5, length(d));
  gl_FragColor = vec4(vColor * a * vAlpha, 1.);
}`

interface Drip {
  x: number
  z: number
  rate: number
  phase: number
}

interface Air {
  group: Group
  drips: Drip[]
  scale: { value: number }
  burst(x: number, z: number, strength: number): void
  dripOver(wet: (x: number, z: number) => boolean): void
}

export const FALL_TIME = Math.sqrt(2.7 / 4.9)
const DROPS = 160

export function createAir(light: Light, info: BakeInfo): Air {
  const group = new Group()
  const dawn = info.sky !== null
  const half = Math.min(3, info.floor.max[0] - 0.1)
  const glow = (fragmentShader: string, extra: Uniforms = {}): ShaderMaterial =>
    new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader,
      uniforms: withLight(light, extra),
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    })
  const add = (mesh: Mesh | Points, mainOnly = true): void => {
    if (mainOnly) mesh.layers.set(MAIN_ONLY)
    mesh.renderOrder = 5
    mesh.frustumCulled = false
    mesh.updateMatrix()
    mesh.matrixAutoUpdate = false
    group.add(mesh)
  }
  const combine = (parts: BufferGeometry[], material: ShaderMaterial, mainOnly = true): void => {
    if (!parts.length) return
    const merged = mergeGeometries(parts)
    for (const part of parts) part.dispose()
    if (merged) add(new Mesh(merged, material), mainOnly)
  }
  const shaft = glow(SHAFT)
  if (!dawn) {
    const cones: BufferGeometry[] = []
    for (const [x, y, z] of info.lamps) {
      const cone = new CylinderGeometry(0.4, 1.2, y, 48, 1, true)
      const pos = cone.getAttribute('position')
      const norm = cone.getAttribute('normal')
      for (let i = 0; i < pos.count; i++) {
        pos.setXYZ(i, pos.getX(i) + x, pos.getY(i) + y / 2, pos.getZ(i) * 0.85 + z)
        norm.setZ(i, norm.getZ(i) * 0.85)
      }
      cones.push(cone)
    }
    combine(cones, shaft, false)
    const mist = glow(MIST)
    const cards: BufferGeometry[] = []
    for (let z = -8; z > info.exit + 1; z -= 1.9) {
      const card = new PlaneGeometry(2.6, 1.6)
      card.translate(0, 0.8, z)
      cards.push(card)
    }
    combine(cards, mist)
  }
  const rays = glow(RAYS, { rayColor: { value: dawn ? new Color(1.6, 1.15, 0.75) : new Color(0.45, 0.62, 1) } })
  const beams: BufferGeometry[] = []
  for (let i = 0; i < 5; i++) {
    const beam = new PlaneGeometry(dawn ? 3 : 1.8, 8)
    beam.rotateX(-Math.PI / 2 + 0.1)
    beam.translate(0, 0.4 + i * 0.4, info.exit + 4)
    beams.push(beam)
  }
  combine(beams, rays)

  let s = 7
  const rnd = (): number => (s = (s * 16807) % 2147483647) / 2147483647
  const drips: Drip[] = Array.from({ length: dawn ? 0 : 6 }, (_, i) => ({
    x: (rnd() - 0.5) * 1.1,
    z: -1.4 - i * 1.5 - rnd() * 0.5,
    rate: 0.45 + rnd() * 0.5,
    phase: rnd(),
  }))
  const motes = dawn ? 120 : 70
  const first = motes + drips.length
  const total = first + DROPS
  const pos = new Float32Array(total * 3)
  const seed = new Float32Array(total * 4)
  for (let i = 0; i < motes; i++) {
    pos.set([(rnd() - 0.5) * 1.7 * half, 0.2 + rnd() * 2.3, -0.5 - rnd() * Math.min(10, -info.exit - 1)], i * 3)
    seed.set([rnd(), rnd(), rnd(), 0], i * 4)
  }
  drips.forEach((d, i) => {
    pos.set([d.x, 2.7, d.z], (motes + i) * 3)
    seed.set([d.rate, d.phase, 0, 1], (motes + i) * 4)
  })
  for (let i = first; i < total; i++) seed.set([0, 0, -10, 2], i * 4)
  const geometry = new BufferGeometry()
  const where = new BufferAttribute(pos, 3).setUsage(DynamicDrawUsage)
  const how = new BufferAttribute(seed, 4).setUsage(DynamicDrawUsage)
  geometry.setAttribute('position', where)
  geometry.setAttribute('seed', how)
  const scale = { value: 900 }
  add(
    new Points(
      geometry,
      new ShaderMaterial({
        vertexShader: MOTE_VERT,
        fragmentShader: MOTE_FRAG,
        uniforms: withLight(light, { scale }),
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    ),
  )
  let next = 0
  return {
    group,
    drips,
    scale,
    dripOver(wet) {
      drips.forEach((drip, i) => how.setW(motes + i, wet(drip.x, drip.z) ? 1 : 1.25))
      how.needsUpdate = true
    },
    burst(x, z, strength) {
      const n = Math.round(8 * strength)
      for (let k = 0; k < n; k++) {
        const i = first + (next++ % DROPS)
        const a = rnd() * Math.PI * 2
        const r = (0.3 + rnd() * 0.6) * strength
        pos.set([x, 0.01, z], i * 3)
        seed.set([Math.cos(a) * r + 1e-3, Math.sin(a) * r, light.time.value, 2], i * 4)
      }
      where.needsUpdate = how.needsUpdate = true
    },
  }
}
