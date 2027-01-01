import { Color, Vector2, Vector3, Vector4, type IUniform, type Texture } from 'three'
import type { BakeInfo } from './field.ts'

export type Uniforms = Record<string, IUniform>

export interface Light {
  uniforms: Uniforms
  baseGain: { value: number }
  cabinGain: { value: number }
  lamps: { value: Vector4 }
  hallTint: { value: Color }
  door: { value: number }
  time: { value: number }
  flash: { value: number }
  beam: { value: number }
  beamColor: { value: Color }
  fog: { value: number }
  fogColor: { value: Color }
  mirrorPass: { value: number }
  casters: { value: Vector4[] }
  casterShape: { value: Vector4[] }
}

const BEAM_AT = new Vector3(0.25, 2.25, 0.9)

export function createLight(info: BakeInfo): Light {
  const light = {
    baseGain: { value: 1 },
    cabinGain: { value: 1 },
    lamps: { value: new Vector4(1, 1, 1, 1) },
    hallTint: { value: new Color(1, 1, 1) },
    door: { value: 1 },
    time: { value: 0 },
    flash: { value: 0 },
    beam: { value: 0 },
    beamColor: { value: new Color(1, 0.82, 0.6) },
    fog: { value: 0.05 },
    fogColor: { value: new Color(0.05, 0.07, 0.09) },
    mirrorPass: { value: 0 },
    casters: { value: [new Vector4(0, 0, 0, 0), new Vector4(0, 0, 0, 0)] },
    casterShape: { value: [new Vector4(), new Vector4()] },
  }
  const z = info.lamps.map((lamp) => lamp[2])
  return {
    ...light,
    uniforms: {
      ...light,
      ranges: { value: new Vector2(info.range.base, info.range.hall) },
      power: { value: info.power },
      lampZ: { value: new Vector4(z[0], z[1], z[2], z[3]) },
      beamAt: { value: BEAM_AT },
    },
  }
}

export function withLight(light: Light, extra: Uniforms): Uniforms {
  return { ...light.uniforms, ...extra }
}

export function slot(value: Texture | null): { value: Texture | null } {
  return { value }
}

export const COMMON = `
uniform float baseGain, cabinGain, door, time, flash, beam, fog, power, mirrorPass;
uniform vec4 lamps, lampZ;
uniform vec3 hallTint, beamColor, fogColor, beamAt;
uniform vec2 ranges;
uniform vec4 casters[2];
uniform vec4 casterShape[2];

vec3 safe(vec3 c){ return (any(isnan(c)) || any(isinf(c))) ? vec3(0.) : clamp(c, 0., 40.); }
float hash12(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + 1.), f.x), f.y);
}
float fbm(vec2 p){ return noise(p) * .55 + noise(p * 2.13 + 7.1) * .3 + noise(p * 4.37 + 3.3) * .15; }

float lampGain(float z){
  vec4 d = (vec4(z) - lampZ) / 1.7;
  vec4 w = exp(-d * d) + 1e-4;
  return dot(w, lamps) / dot(w, vec4(1.));
}
float inside(vec3 p){ return smoothstep(-.08, .08, p.z); }
vec3 hallLight(vec3 p){
  float through = mix(1., door * door * exp(-max(p.z, 0.) * .6), inside(p));
  return hallTint * lampGain(p.z) * through;
}
vec3 baseLight(vec3 p){
  float k = inside(p);
  float spill = mix(1., mix(.55, 1., door), smoothstep(-4., -.1, p.z));
  return vec3(mix(baseGain * spill, cabinGain, k));
}
vec3 decodeBase(vec3 c){ return pow(c, vec3(power)) * ranges.x; }
vec3 decodeHall(vec3 c){ return pow(c, vec3(power)) * ranges.y; }

vec3 stormLight(vec3 p){
  float reach = exp(-max(p.z + 15., 0.) * .16) * mix(1., door, inside(p));
  return vec3(.55, .7, 1.) * flash * reach;
}

float beamMask(vec3 p){
  vec3 d = p - beamAt;
  float t = -beamAt.z / min(d.z, -1e-3);
  vec3 hit = beamAt + d * t;
  float gap = .62 * door;
  float open = (1. - smoothstep(gap - .06, gap + .06, abs(hit.x))) * (1. - smoothstep(2.05, 2.2, hit.y));
  float cone = smoothstep(.72, .97, dot(normalize(d), normalize(vec3(-.03, -.22, -1.))));
  float fall = 1. / (1. + dot(d, d) * .09);
  return mix(open, 1., step(beamAt.z - .9, p.z)) * cone * fall * beam;
}

vec3 applyFog(vec3 c, vec3 p){
  vec3 eye = vec3(cameraPosition.x, abs(cameraPosition.y), cameraPosition.z);
  float dist = length(p - eye);
  float outside = max(-p.z, 0.) / max(dist, 1e-3);
  float amount = 1. - exp(-fog * dist * min(outside * 1.15, 1.));
  float glow = lampGain(p.z) * .5;
  vec3 air = fogColor * baseGain + hallTint * glow * .012 + stormLight(p) * .25;
  return mix(c, air, amount);
}
`
