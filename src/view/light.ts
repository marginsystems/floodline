import { Color, Matrix4, Vector2, Vector3, Vector4, type IUniform, type Texture } from 'three'
import type { BakeInfo } from './field.ts'

export type Uniforms = Record<string, IUniform>
type Slot<T> = { value: T }

export const CASTERS = 24

export interface Light {
  uniforms: Uniforms
  baseGain: Slot<number>
  baseTint: Slot<Color>
  cabinGain: Slot<number>
  lamps: Slot<Vector4>
  lampAt: Slot<Vector3[]>
  hallTint: Slot<Color>
  lampColor: Slot<Color>
  door: Slot<number>
  time: Slot<number>
  flash: Slot<number>
  beam: Slot<number>
  beamColor: Slot<Color>
  beamAt: Slot<Vector3>
  key: Slot<number>
  keyAt: Slot<Vector3>
  fog: Slot<number>
  fogColor: Slot<Color>
  far: Slot<number>
  gloom: Slot<number>
  mirrorPass: Slot<number>
  rise: Slot<number>
  ranges: Slot<Vector2>
  power: Slot<number>
  casters: Slot<Vector4[]>
  beamMatrix: Slot<Matrix4>
  keyMatrix: Slot<Matrix4>
  beamShadow: Slot<Texture | null>
  keyShadow: Slot<Texture | null>
  envMap: Slot<Texture | null>
  use(info: BakeInfo, env: Texture): void
  copy(from: Light): void
}

const BEAM_HEIGHT = 2.3

export function createLight(from?: Light): Light {
  const shared = {
    baseGain: { value: 1 },
    baseTint: { value: new Color(1, 1, 1) },
    cabinGain: from?.cabinGain ?? { value: 1 },
    lamps: { value: new Vector4(1, 1, 1, 1) },
    lampAt: { value: [0, 1, 2, 3].map(() => new Vector3()) },
    hallTint: { value: new Color(1, 1, 1) },
    lampColor: { value: new Color(1, 1, 1) },
    door: from?.door ?? { value: 1 },
    time: from?.time ?? { value: 0 },
    flash: { value: 0 },
    beam: { value: 0 },
    beamColor: { value: new Color(1, 0.84, 0.66) },
    beamAt: { value: new Vector3(0.3, BEAM_HEIGHT, 1.1) },
    key: { value: 0 },
    keyAt: { value: new Vector3(0, 2.7, -6) },
    fog: { value: 0.04 },
    fogColor: { value: new Color(0.04, 0.055, 0.07) },
    far: { value: -15 },
    gloom: { value: 0 },
    mirrorPass: from?.mirrorPass ?? { value: 0 },
    rise: { value: 0 },
    ranges: { value: new Vector2(1, 1) },
    power: { value: 2.5 },
    casters: { value: Array.from({ length: CASTERS }, () => new Vector4()) },
    beamMatrix: { value: new Matrix4() },
    keyMatrix: { value: new Matrix4() },
    beamShadow: from?.beamShadow ?? slot(null),
    keyShadow: from?.keyShadow ?? slot(null),
    envMap: slot(null),
  }
  return {
    ...shared,
    uniforms: shared,
    use(info, env) {
      shared.ranges.value.set(info.range.base, info.range.hall)
      shared.power.value = info.power
      shared.lampAt.value.forEach((at, i) => at.set(...(info.lamps[i] ?? [0, 2.7, -3 - i * 3])))
      shared.far.value = info.exit
      shared.envMap.value = env
    },
    copy(other) {
      for (const name of ['baseGain', 'beam', 'key', 'fog', 'far', 'gloom', 'flash'] as const)
        shared[name].value = other[name].value
      for (const name of ['baseTint', 'hallTint', 'lampColor', 'fogColor'] as const)
        shared[name].value.copy(other[name].value)
      shared.lamps.value.copy(other.lamps.value)
      shared.lampAt.value.forEach((at, i) => at.copy(other.lampAt.value[i]))
      shared.keyAt.value.copy(other.keyAt.value)
      shared.envMap.value = other.envMap.value
      shared.ranges.value.copy(other.ranges.value)
      shared.power.value = other.power.value
    },
  }
}

export function lift(light: Light, rise: number): void {
  light.rise.value = rise
  light.beamAt.value.y = BEAM_HEIGHT - rise
}

export function withLight(light: Light, extra: Uniforms): Uniforms {
  return { ...light.uniforms, ...extra }
}

export function slot(value: Texture | null): Slot<Texture | null> {
  return { value }
}

export const COMMON = `
uniform float baseGain, cabinGain, door, time, flash, beam, key, fog, power, mirrorPass, far, gloom, rise;
#define eye (cameraPosition - vec3(0., rise, 0.))
uniform vec4 lamps;
uniform vec3 lampAt[4];
uniform vec3 hallTint, lampColor, baseTint, beamColor, fogColor, beamAt, keyAt;
uniform vec2 ranges;
uniform vec4 casters[${CASTERS}];

vec3 safe(vec3 c){ return (any(isnan(c)) || any(isinf(c))) ? vec3(0.) : clamp(c, 0., 24.); }
float luma(vec3 c){ return dot(c, vec3(.2126, .7152, .0722)); }
float hash12(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + 1.), f.x), f.y);
}
float fbm(vec2 p){ return noise(p) * .55 + noise(p * 2.13 + 7.1) * .3 + noise(p * 4.37 + 3.3) * .15; }
float resolved(float frequency, float footprint){ return 1. - smoothstep(.25, .6, frequency * footprint); }

float lampGain(float z){
  vec4 d = (vec4(z) - vec4(lampAt[0].z, lampAt[1].z, lampAt[2].z, lampAt[3].z)) / 1.7;
  vec4 w = exp(-d * d) + 1e-4;
  return dot(w, lamps) / dot(w, vec4(1.));
}
float inside(vec3 p){ return smoothstep(-.08, .08, p.z); }
float dusk(vec3 p){
  float drop = max(lampAt[1].y - p.y, 0.);
  float past = (lampAt[1].z - p.z) / (drop * .9 + 1.25);
  float room = 1. - smoothstep(1.5, 1.85, abs(p.x));
  return mix(1., (1. - smoothstep(.5, 1.35, past)) * mix(1., room, step(p.z, 0.)), gloom);
}
float scallop(vec3 p){
  vec2 off = (vec2(p.z) - vec2(lampAt[0].z, lampAt[1].z)) / (.45 + .5 * max(lampAt[0].y - p.y, 0.));
  float sum = exp(-off.x * off.x) + exp(-off.y * off.y);
  return mix(1., .34 + .92 * sum, gloom * (1. - inside(p)));
}
vec3 hallLight(vec3 p){
  float through = mix(1., door * door * exp(-max(p.z, 0.) * .6), inside(p));
  return hallTint * lampGain(p.z) * through * scallop(p) * dusk(p);
}
vec3 baseLight(vec3 p){
  float spill = mix(1., mix(.55, 1., door), smoothstep(-4., -.1, p.z));
  return mix(baseTint * baseGain * spill * dusk(p), vec3(cabinGain), inside(p));
}
vec3 decodeBase(vec3 c){ return pow(max(c, 0.), vec3(power)) * ranges.x; }
vec3 decodeHall(vec3 c){ return pow(max(c, 0.), vec3(power)) * ranges.y; }

vec3 stormLight(vec3 p){
  float reach = exp(-max(p.z - far, 0.) * .16) * mix(1., door, inside(p));
  return vec3(.55, .7, 1.) * flash * reach;
}

float beamMask(vec3 p){
  if (gloom > 0. && abs(p.x) > 1.52 && p.z < 0.) return 0.;
  vec3 d = p - beamAt;
  float t = -beamAt.z / min(d.z, -1e-3);
  vec3 hit = beamAt + d * t;
  float gap = .62 * door;
  float open = (1. - smoothstep(gap - .08, gap + .08, abs(hit.x))) * (1. - smoothstep(2., 2.2, hit.y));
  float cone = smoothstep(.8, .985, dot(normalize(d), normalize(vec3(-.04, -.2, -1.))));
  float fall = (1. - gloom * smoothstep(4., 9., -p.z)) / (1. + dot(d, d) * .07);
  return mix(open, 1., smoothstep(-.05, .05, p.z)) * cone * fall * beam;
}

vec3 applyFog(vec3 c, vec3 p){
  vec3 seen = vec3(eye.x, abs(eye.y), eye.z);
  float dist = length(p - seen);
  float outside = max(-p.z, 0.) / max(dist, 1e-3);
  float amount = 1. - exp(-fog * dist * min(outside * 1.15, 1.));
  vec3 air = (fogColor * baseTint * baseGain + hallTint * lampGain(p.z) * .006) * dusk(p) + stormLight(p) * .25;
  return mix(c, air, amount);
}
`
