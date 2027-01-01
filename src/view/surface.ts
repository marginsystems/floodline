import {
  Color,
  DataTexture,
  Mesh,
  MeshStandardMaterial,
  RGBAFormat,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Group,
  type Texture,
} from 'three'
import type { Assets, Surface } from './assets.ts'
import { emptyCube, sampleField, type Field, type Vec3 } from './field.ts'
import { COMMON, slot, withLight, type Light } from './light.ts'

export const VERTEX = `
attribute vec2 uv1;
varying vec3 vWorld, vNormal;
varying vec2 vUv, vUv1;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.);
  vWorld = w.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vUv = uv; vUv1 = uv1;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

export const SHADING = `
uniform sampler2D envMap;
vec3 perturb(vec3 n, vec3 p, vec2 uv, vec3 t, float flipGreen){
  vec3 dp1 = dFdx(p), dp2 = dFdy(p);
  vec2 du1 = dFdx(uv), du2 = dFdy(uv);
  vec3 a = cross(dp2, n), b = cross(n, dp1);
  vec3 T = a * du1.x + b * du2.x;
  vec3 B = a * du1.y + b * du2.y;
  float s = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20));
  vec3 m = mat3(T * s, B * s * flipGreen, n) * t;
  return dot(m, m) > 1e-8 ? normalize(m) : n;
}
vec3 envAt(vec3 r, float rough){
  vec2 uv = vec2(atan(r.z, r.x) * .15915494 + .5, asin(clamp(r.y, -1., 1.)) * .31830989 + .5);
  return safe(textureLod(envMap, uv, rough * 7.).rgb);
}
float spec(vec3 n, vec3 v, vec3 l, float rough){
  vec3 h = normalize(v + l);
  float a = max(rough * rough, .02), a2 = a * a;
  float nh = clamp(dot(n, h), 0., 1.);
  float d = nh * nh * (a2 - 1.) + 1.;
  return min(a2 / (3.14159 * d * d), 60.) * max(dot(n, l), 0.) * .25;
}
uniform sampler2D shadowA, shadowB;
float castShadow(vec3 p, vec3 from){
  float lit = 1.;
  for (int i = 0; i < 2; i++) {
    vec4 c = casters[i];
    if (c.w <= 0.) continue;
    float dz = p.z - from.z;
    if (abs(dz) < 1e-3) continue;
    float t = (c.y - from.z) / dz;
    if (t <= 0. || t >= 1.) continue;
    vec3 hit = from + (p - from) * t;
    vec2 uv = vec2((hit.x - c.x) / casterShape[i].x + .5, hit.y / c.z);
    if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) continue;
    vec2 at = vec2((uv.x + casterShape[i].y) / 3., uv.y);
    float lod = 2. + (1. - t) * length(p - from) * 1.5;
    float a = i == 0 ? textureLod(shadowA, at, lod).a : textureLod(shadowB, at, lod).a;
    lit *= 1. - a * c.w;
  }
  return lit;
}
vec3 liveLight(vec3 p, vec3 n, vec3 v, vec3 albedo, vec3 f0, float rough, float metal){
  vec3 sum = vec3(0.);
  float m = beamMask(p);
  if (m > .001) {
    vec3 l = normalize(beamAt - p);
    vec3 e = beamColor * m * castShadow(p, beamAt);
    sum += e * (albedo * (1. - metal) * max(dot(n, l), 0.) + f0 * spec(n, v, l, rough) * 3.);
  }
  if (p.z < 0.) {
    for (int i = 0; i < 4; i++) {
      vec3 d = vec3(0., 2.7, lampZ[i]) - p;
      float r2 = dot(d, d);
      if (r2 > 16.) continue;
      vec3 l = d * inversesqrt(r2);
      sum += hallTint * vec3(.8, 1., .86) * lamps[i] * f0 * spec(n, v, l, rough) * 2.2 / (1. + r2);
    }
  } else {
    vec3 d = vec3(0., 2.4, .75) - p;
    vec3 l = normalize(d);
    sum += vec3(1., .62, .32) * cabinGain * f0 * spec(n, v, l, rough) * 1.6 / (1. + dot(d, d));
  }
  return sum;
}
vec3 shade(vec3 p, vec3 g, vec3 n, vec3 albedo, float rough, float metal, float ao, vec3 light){
  vec3 v = normalize(cameraPosition - p);
  vec3 f0 = mix(vec3(.04), albedo, metal);
  float nv = clamp(dot(n, v), 0., 1.);
  vec3 fres = f0 + (max(vec3(1. - rough), f0) - f0) * pow(1. - nv, 5.);
  vec3 r = reflect(-v, n);
  vec3 env = envAt(r, rough);
  float envL = dot(env, vec3(.3, .6, .1));
  vec3 refl = mix(light, env / max(envL, .05) * dot(light, vec3(.3, .6, .1)) * .8 + env * .25 * (p.z > 0. ? cabinGain : .5), .6);
  float relief = clamp(1. + dot(n - g, normalize(vec3(0., 1., .3))) * 1.4, .55, 1.5);
  vec3 c = albedo * (1. - metal * .75) * light * relief * ao;
  c += refl * fres * ao * (1. - rough * .6);
  c += liveLight(p, n, v, albedo, f0, rough, metal);
  return applyFog(c, p);
}
`

const BAKED = `
${COMMON}
${SHADING}
varying vec3 vWorld, vNormal;
varying vec2 vUv, vUv1;
uniform sampler2D colorMap, normalMap, armMap, lightBase, lightHall;
uniform vec3 wallTint;
uniform float damp, bakedOn;
void main(){
  vec3 g = normalize(vNormal);
  vec3 albedo = texture2D(colorMap, vUv).rgb;
  vec3 arm = texture2D(armMap, vUv).rgb;
  vec3 t = texture2D(normalMap, vUv).xyz * 2. - 1.;
  vec3 n = perturb(g, vWorld, vUv, t, -1.);
  float rough = arm.g, metal = arm.b;
  if (vWorld.z < -.1) {
    albedo *= wallTint;
    vec2 w = vec2(vWorld.z + vWorld.x, vWorld.y);
    float streak = fbm(vec2(w.x * 5., w.y * .35));
    float wet = smoothstep(.52, .7, streak) * damp * (1. - abs(g.y));
    float run = smoothstep(.7, 1., noise(vec2(w.x * 40., w.y * 1.5 + time * 1.8)));
    albedo *= 1. - wet * .45;
    rough = mix(rough, .12 + run * .1, wet);
    n = normalize(n + vec3(0., run * wet * .08, 0.));
  }
  vec3 light = decodeBase(texture2D(lightBase, vUv1).rgb) * baseLight(vWorld)
    + decodeHall(texture2D(lightHall, vUv1).rgb) * hallLight(vWorld);
  light = light * bakedOn + stormLight(vWorld) * (.4 + .6 * max(-g.z, 0.) + .3 * max(g.y, 0.));
  gl_FragColor = vec4(safe(shade(vWorld, g, n, albedo, rough, metal, arm.r, light)), 1.);
}`

const PROBED = `
${COMMON}
${SHADING}
varying vec3 vWorld, vNormal;
varying vec2 vUv, vUv1;
uniform sampler2D colorMap, normalMap, armMap;
uniform vec3 cube[6];
uniform vec3 tint;
uniform vec2 tiling;
uniform vec3 finish;
uniform float desat;
uniform float brushed;
void main(){
  vec3 g = normalize(vNormal);
  vec2 uv = vUv * tiling;
  if (brushed > 0.) uv = vec2(vUv1.x + vWorld.z, vUv1.y) * tiling;
  vec3 albedo = texture2D(colorMap, uv).rgb;
  albedo = mix(albedo, vec3(dot(albedo, vec3(.3, .6, .1))), desat) * tint;
  vec3 arm = texture2D(armMap, uv).rgb;
  vec3 t = texture2D(normalMap, uv).xyz * 2. - 1.;
  t.xy *= finish.z;
  if (brushed > 0.) {
    float grain = noise(vec2(vUv1.x * 400., vUv1.y * 3.)) * .6 + noise(vec2(vUv1.x * 90., vUv1.y * 1.5)) * .4;
    float grime = fbm(vUv1 * 3.) * (1. - smoothstep(0., 1.2, vUv1.y));
    albedo = mix(albedo, vec3(.3), brushed) * (.85 + grain * .3) * (1. - grime * .6);
    t.x += (grain - .5) * .08;
    arm.g = mix(arm.g, .45 + grain * .2 + grime * .3, brushed);
    arm.r = mix(arm.r, 1., brushed);
  }
  vec3 n = perturb(g, vWorld, uv, normalize(t), 1.);
  vec3 w = n * n;
  vec3 light = w.x * (n.x > 0. ? cube[0] : cube[1]) + w.y * (n.y > 0. ? cube[2] : cube[3]) + w.z * (n.z > 0. ? cube[4] : cube[5]);
  gl_FragColor = vec4(safe(shade(vWorld, g, n, albedo, clamp(arm.g * finish.x, .08, 1.), finish.y, arm.r, light)), 1.);
}`

const GLOW = `
${COMMON}
varying vec3 vWorld, vNormal;
varying vec2 vUv, vUv1;
uniform sampler2D colorMap;
uniform float strength, isHall, dawn;
void main(){
  vec3 e = texture2D(colorMap, vUv).rgb;
  vec3 c;
  if (isHall > .5) {
    c = e * .03 + e * strength * lampGain(vWorld.z) * hallTint;
  } else if (vWorld.z < -14.) {
    vec2 w = vWorld.xy;
    float col = floor(w.x * 60.);
    float drop = fract(w.y * .7 + time * (.4 + hash12(vec2(col, 1.))) + hash12(vec2(col, 7.)));
    float rain = smoothstep(.92, 1., drop) * .5;
    vec3 sky = mix(e, vec3(dot(e, vec3(.33))) * vec3(1.5, 1.05, .7) * 1.6, dawn);
    c = sky * strength * (baseGain + flash * 3.) * (1. - rain * .5);
  } else {
    c = e * strength * (vWorld.z > 0. ? cabinGain : baseGain);
  }
  gl_FragColor = vec4(safe(applyFog(c, vWorld)), 1.);
}`

interface Look {
  tint?: [number, number, number]
  tiling?: [number, number]
  rough?: number
  metal?: number
  bump?: number
  desat?: number
  brushed?: number
}

interface Probed {
  material: ShaderMaterial
  at: Vec3
  gain: number
}

export interface Shared {
  [name: string]: { value: Texture | null }
  envMap: { value: Texture }
  shadowA: { value: Texture | null }
  shadowB: { value: Texture | null }
}

export interface Surfaces {
  world: Group
  wallTint: Color
  damp: { value: number }
  dawn: { value: number }
  bakedOn: { value: number }
  probesOn: { value: number }
  shared: Shared
  probed(surface: Surface | null, at: Vec3, look?: Look): Probed
  update(): void
}

function plain(r: number, g: number, b: number): Texture {
  const map = new DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, RGBAFormat)
  map.needsUpdate = true
  return map
}

function lampGainAt(light: Light, lamps: Vec3[], z: number): number {
  const gains = light.lamps.value.toArray()
  let sum = 0
  let total = 0
  lamps.forEach((lamp, i) => {
    const d = (z - lamp[2]) / 1.7
    const w = Math.exp(-d * d) + 1e-4
    sum += w * gains[i]
    total += w
  })
  return sum / total
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export interface Probe {
  (at: Vec3, out: Vector3[], gain?: number): void
}

function createProbe(field: Field, light: Light, lamps: Vec3[], on: { value: number }): Probe {
  const base = emptyCube()
  const hall = emptyCube()
  return (at, out, gain = 1) => {
    sampleField(field.grid, field.base, at, base)
    sampleField(field.grid, field.hall, at, hall)
    const inside = smooth(-0.08, 0.08, at[2])
    const door = light.door.value
    const spill = 1 + (0.55 + 0.45 * door - 1) * smooth(-4, -0.1, at[2])
    const b = light.baseGain.value * spill * (1 - inside) + light.cabinGain.value * inside
    const through = 1 + (door * door * Math.exp(-Math.max(at[2], 0) * 0.6) - 1) * inside
    const h = lampGainAt(light, lamps, at[2]) * through
    const tint = light.hallTint.value
    const storm = light.flash.value * Math.exp(-Math.max(at[2] + 15, 0) * 0.16) * (1 + (door - 1) * inside)
    const k = gain * on.value
    for (let i = 0; i < 6; i++) {
      const s = storm * (i === 5 ? 1 : 0.4)
      out[i].set(
        (base[i * 3] * b + hall[i * 3] * h * tint.r) * k + s * 0.55,
        (base[i * 3 + 1] * b + hall[i * 3 + 1] * h * tint.g) * k + s * 0.7,
        (base[i * 3 + 2] * b + hall[i * 3 + 2] * h * tint.b) * k + s,
      )
    }
  }
}

export function cubeSlots(): Vector3[] {
  return Array.from({ length: 6 }, () => new Vector3())
}

export function createSurfaces(assets: Assets, light: Light, anisotropy: number): Surfaces & { probe: Probe } {
  const shared: Shared = { envMap: { value: assets.env }, shadowA: slot(null), shadowB: slot(null) }
  const wallTint = new Color(1, 1, 1)
  const damp = { value: 0.6 }
  const dawn = { value: 0 }
  const bakedOn = { value: 1 }
  const probesOn = { value: 1 }
  const probe = createProbe(assets.field, light, assets.info.lamps, probesOn)
  const flat: Surface = { color: plain(255, 255, 255), normal: plain(128, 128, 255), arm: plain(255, 255, 0) }
  const items: { item: Probed; cube: Vector3[] }[] = []

  assets.world.traverse((node) => {
    if (!(node instanceof Mesh)) return
    const source: unknown = node.material
    if (!(source instanceof MeshStandardMaterial)) return
    for (const map of [source.map, source.normalMap, source.roughnessMap]) if (map) map.anisotropy = anisotropy
    if (source.name.startsWith('lamp_')) {
      node.material = new ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: GLOW,
        uniforms: withLight(light, {
          colorMap: slot(source.emissiveMap ?? source.map),
          strength: { value: source.emissiveIntensity },
          isHall: { value: source.name === 'lamp_hall' ? 1 : 0 },
          dawn,
        }),
      })
      return
    }
    node.material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: BAKED,
      uniforms: withLight(light, {
        ...shared,
        colorMap: slot(source.map),
        normalMap: slot(source.normalMap),
        armMap: slot(source.roughnessMap),
        lightBase: slot(assets.light.base),
        lightHall: slot(assets.light.hall),
        wallTint: { value: wallTint },
        damp,
        bakedOn,
      }),
    })
  })

  return {
    world: assets.world,
    wallTint,
    damp,
    dawn,
    bakedOn,
    probesOn,
    shared,
    probe,
    probed(surface, at, look = {}) {
      const maps = surface ?? flat
      const cube = cubeSlots()
      const material = new ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: PROBED,
        uniforms: withLight(light, {
          ...shared,
          colorMap: slot(maps.color),
          normalMap: slot(maps.normal),
          armMap: slot(maps.arm),
          cube: { value: cube },
          tint: { value: new Color(...(look.tint ?? [1, 1, 1])) },
          tiling: { value: new Vector2(...(look.tiling ?? [1, 1])) },
          finish: { value: new Vector3(look.rough ?? 0.6, look.metal ?? 0, look.bump ?? 1) },
          desat: { value: look.desat ?? 0 },
          brushed: { value: look.brushed ?? 0 },
        }),
      })
      const item = { material, at, gain: 1 }
      items.push({ item, cube })
      return item
    },
    update() {
      for (const { item, cube } of items) probe(item.at, cube, item.gain)
    },
  }
}
