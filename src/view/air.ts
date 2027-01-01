import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  PlaneGeometry,
  Points,
  ShaderMaterial,
} from 'three'
import type { Vec3 } from './field.ts'
import { COMMON, withLight, type Light } from './light.ts'
import { MAIN_ONLY } from './optics.ts'

const VERT = `
varying vec3 vWorld, vNormal;
varying vec2 vUv;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.);
  vWorld = w.xyz; vUv = uv;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`

const SHAFT = `
${COMMON}
varying vec3 vWorld, vNormal;
varying vec2 vUv;
void main(){
  vec3 v = normalize(cameraPosition - vWorld);
  float soft = pow(clamp(abs(dot(normalize(vNormal), v)), 1e-4, 1.), 2.5);
  float fall = pow(clamp(vUv.y, 1e-4, 1.), 1.6) * (1. - smoothstep(.93, 1., vUv.y));
  float dust = .6 + .8 * fbm(vec2(vWorld.x * 3. + vWorld.z * 2., vWorld.y * 2. - time * .15));
  vec3 c = hallTint * vec3(.8, 1., .86) * lampGain(vWorld.z) * soft * fall * dust * .05;
  gl_FragColor = vec4(safe(c), 1.);
}`

const MIST = `
${COMMON}
varying vec3 vWorld, vNormal;
varying vec2 vUv;
void main(){
  vec2 p = vWorld.xy;
  float n = fbm(vec2(p.x * 1.3 + time * .08 + vWorld.z, p.y * 1.8 - time * .03));
  float low = exp(-p.y * 1.8) * smoothstep(0., .35, p.y) * (1. - smoothstep(.7, 1.5, p.y)) * (1. - smoothstep(.5, 1.25, abs(p.x)));
  float a = smoothstep(.35, .8, n) * low;
  vec3 c = (fogColor * 2. * baseGain + hallTint * lampGain(vWorld.z) * .12 + stormLight(vWorld) * .5) * a * .22;
  gl_FragColor = vec4(safe(c), 1.);
}`

const RAYS = `
${COMMON}
varying vec3 vWorld, vNormal;
varying vec2 vUv;
void main(){
  float along = pow(clamp(vUv.y, 1e-4, 1.), 2.2);
  float across = smoothstep(0., .35, vUv.x) * (1. - smoothstep(.65, 1., vUv.x));
  float bars = .55 + .45 * smoothstep(.0, .08, abs(vUv.x - .5));
  float n = .7 + .6 * fbm(vec2(vUv.x * 6., vUv.y * 2. + time * .1));
  vec3 c = vec3(.45, .62, 1.) * (baseGain * .05 + flash * .35) * along * across * bars * n;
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
  if (seed.w > .5) {
    float t = fract(time * seed.x + seed.y) / seed.x;
    p.y = 2.7 - 4.9 * t * t;
    vAlpha = step(0., p.y) * .9;
    size = .16;
  } else {
    p += vec3(sin(time * .3 + seed.x * 40.), sin(time * .21 + seed.y * 30.) * .6, cos(time * .25 + seed.z * 20.)) * .25;
    vAlpha = .25 + .5 * sin(time + seed.z * 50.) * .5;
    size = .012;
  }
  vColor = vec3(.5, .6, .8) * .25 * baseGain + hallTint * lampGain(p.z) * .9 * step(p.z, 0.) + stormLight(p);
  if (p.z > 0.) vColor = vec3(1., .7, .4) * .5 * cabinGain;
  vec4 mv = viewMatrix * vec4(p, 1.);
  gl_PointSize = clamp(size * scale / -mv.z, 1., 64.);
  gl_Position = projectionMatrix * mv;
}`

const MOTE_FRAG = `
varying float vAlpha;
varying vec3 vColor;
varying float vKind;
void main(){
  vec2 d = gl_PointCoord - .5;
  float a = vKind > .5 ? (1. - smoothstep(0., .06, abs(d.x))) * (1. - smoothstep(0., .5, abs(d.y))) : 1. - smoothstep(0., .5, length(d));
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
}

export const FALL_TIME = Math.sqrt(2.7 / 4.9)

export function createAir(light: Light, lamps: Vec3[]): Air {
  const group = new Group()
  const glow = (fragmentShader: string): ShaderMaterial =>
    new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader,
      uniforms: withLight(light, {}),
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    })
  const add = (mesh: Mesh | Points, mainOnly = true): void => {
    if (mainOnly) mesh.layers.set(MAIN_ONLY)
    mesh.renderOrder = 5
    mesh.frustumCulled = false
    group.add(mesh)
  }
  const shaft = glow(SHAFT)
  for (const [x, y, z] of lamps) {
    const cone = new Mesh(new CylinderGeometry(0.45, 1.25, y, 32, 1, true), shaft)
    cone.scale.set(1, 1, 0.8)
    cone.position.set(x, y / 2, z)
    add(cone, false)
  }
  const mist = glow(MIST)
  for (let z = -4; z > -14; z -= 1.9) {
    const card = new Mesh(new PlaneGeometry(2.6, 1.6), mist)
    card.position.set(0, 0.8, z)
    add(card)
  }
  const rays = glow(RAYS)
  for (let i = 0; i < 4; i++) {
    const beam = new Mesh(new PlaneGeometry(1.7, 7), rays)
    beam.rotation.x = -Math.PI / 2 + 0.1
    beam.position.set(0, 0.5 + i * 0.45, -11.6)
    add(beam)
  }

  let s = 7
  const rnd = (): number => (s = (s * 16807) % 2147483647) / 2147483647
  const drips: Drip[] = Array.from({ length: 9 }, (_, i) => ({
    x: (rnd() - 0.5) * 1.3,
    z: -1.2 - i * 1.25 - rnd() * 0.5,
    rate: 0.5 + rnd() * 0.6,
    phase: rnd(),
  }))
  const motes = 260
  const pos = new Float32Array((motes + drips.length) * 3)
  const seed = new Float32Array((motes + drips.length) * 4)
  for (let i = 0; i < motes; i++) {
    pos.set([(rnd() - 0.5) * 2.2, 0.2 + rnd() * 2.3, 1.2 - rnd() * 12], i * 3)
    seed.set([rnd(), rnd(), rnd(), 0], i * 4)
  }
  drips.forEach((d, i) => {
    pos.set([d.x, 2.7, d.z], (motes + i) * 3)
    seed.set([d.rate, d.phase, 0, 1], (motes + i) * 4)
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(pos, 3))
  geometry.setAttribute('seed', new BufferAttribute(seed, 4))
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
  return { group, drips, scale }
}
