import { Mesh, PlaneGeometry, ShaderMaterial, Vector4 } from 'three'
import type { Place } from './assets.ts'
import { SEAM } from './levels.ts'
import { CASTERS, COMMON, slot, withLight, type Light } from './light.ts'
import { FLOOR_ONLY, type Mirrors } from './optics.ts'
import { isWet, NO_POOL, type Pool } from './puddles.ts'
import { SHADING, VERTEX } from './shading.ts'

const RINGS = 16

const floorShader = (count: number): string => `
${COMMON}
${SHADING}
varying vec3 vWorld, vNormal;
varying vec2 vUv, vUv1;
uniform sampler2D colorMap, normalMap, armMap, metalMap, metalNormal, metalArm, lightBase, lightHall;
uniform sampler2D mirrorSharp, mirrorSoft, mirrorWide;
uniform vec4 rect, pools[${count}], rings[${RINGS}];
uniform vec2 res;
uniform float tile, flood, shift, bakedOn, mirrorOn, sheen, dawnKey, ragged, gloss;

float edgeAt(vec2 p){
  float e = 9.;
  for (int i = 0; i < ${count}; i++) e = min(e, length((p - pools[i].xy) / pools[i].zw));
  return e;
}
vec3 streak(vec2 uv){
  vec3 s = vec3(0.);
  for (int i = -3; i <= 3; i++) {
    float o = float(i) / 3.;
    s += texture2D(mirrorSoft, clamp(uv + vec2(0., o * .035), .002, .998)).rgb * (1. - abs(o) * .6);
  }
  return s / 4.6;
}
vec3 mirrored(vec2 uv, float blur){
  uv = clamp(uv, .002, .998);
  vec3 a = texture2D(mirrorSharp, uv).rgb, b = texture2D(mirrorSoft, uv).rgb, c = texture2D(mirrorWide, uv).rgb;
  return blur < .5 ? mix(a, b, blur * 2.) : mix(b, c, blur * 2. - 1.);
}

void main(){
  vec2 p = vWorld.xz;
  float foot = max(length(dFdx(p)), length(dFdy(p)));
  float cabin = step(.06, p.y);
  vec2 uv = vec2(p.x, -p.y) / tile;
  vec2 muv = p * 1.4;
  vec3 albedo = mix(texture2D(colorMap, uv).rgb * mix(.75, 1., dawnKey), vec3(luma(texture2D(metalMap, muv).rgb)) * .4, cabin);
  vec3 arm = mix(texture2D(armMap, uv).rgb, texture2D(metalArm, muv).rgb, cabin);
  vec3 t = mix(texture2D(normalMap, uv).xyz, texture2D(metalNormal, muv).xyz, cabin) * 2. - 1.;
  float sill = 1. - smoothstep(.055, .055 + max(.01, foot), abs(p.y));
  float groove = sin(p.y * 160.) * resolved(26., foot);
  albedo = mix(albedo, vec3(.1 + .03 * groove), sill);

  float broad = fbm(p * 1.3 + shift);
  float fine = (fbm(p * 6.) - .5) * resolved(6., foot);
  float edge = edgeAt(p) + ((broad - .52) * .8 + fine * .16 + (arm.r - .85) * .25) * ragged - flood + cabin * .3;
  float soft = max(.03, foot * 1.5);
  float wet = (1. - smoothstep(1. - soft, 1. + soft, edge)) * (1. - sill);
  float lane = (1. - smoothstep(.5 + dawnKey * 3., 1.3 + dawnKey * 3., abs(p.x))) * (1. - cabin);
  float dampness = max(1. - smoothstep(1., 1. + ragged, edge), lane * sheen * (.7 + .6 * broad)) * mix(1., .4, cabin);
  dampness = clamp(dampness, 0., 1.);
  albedo *= mix(1., .55, dampness) * mix(1., .65, wet);

  vec2 slope = vec2(0.);
  if (wet > .001) {
    slope = (vec2(noise(p * 5. + time * .3), noise(p * 5. - time * .25 + 5.)) - .5) * .005 * resolved(5., foot);
    for (int i = 0; i < ${RINGS}; i++) {
      vec4 w = rings[i];
      float age = time - w.z;
      if (age < 0. || age > 2.) continue;
      vec2 d = p - w.xy;
      float r = length(d);
      float front = r - age * .5;
      if (front > .2 || front < -.7) continue;
      float k = 42.;
      float env = exp(-front * front * (front > 0. ? 90. : 10.)) * exp(-age * 2.) * w.w;
      env *= 1. - smoothstep(.8, 2.2, k * foot);
      slope += d / max(r, 1e-3) * cos(k * front) * env * .08;
    }
    slope *= 1. - smoothstep(.6, 1., edge);
  }
  vec3 dry = normalize(vec3(t.x, max(t.z, .2), cabin > .5 ? -t.y : t.y));
  dry = normalize(mix(dry, vec3(0, 1, 0), dampness * .6));
  vec3 n = normalize(mix(dry, normalize(vec3(-slope.x, 1., -slope.y)), wet));

  vec2 luv = (p - rect.xy) / rect.zw;
  vec3 base = decodeBase(texture2D(lightBase, luv).rgb) * baseLight(vWorld);
  vec3 hall = decodeHall(texture2D(lightHall, luv).rgb) * hallLight(vWorld);
  float contact = 1.;
  for (int i = 0; i < ${CASTERS}; i++) {
    vec4 c = casters[i];
    if (c.w <= 0.) continue;
    vec2 d = (p - c.xy) / c.z;
    contact *= 1. - c.w * exp(-dot(d, d) * 2.);
  }
  float shadeAmt = key > 0. ? mix(1., .3 + .7 * keyLit(vWorld), key) : 1.;
  vec3 light = (base * mix(1., shadeAmt, .4 + dawnKey * .5) + hall * shadeAmt) * bakedOn * contact + stormLight(vWorld) * .5;
  vec3 v = normalize(eye - vWorld);
  float rough = mix(mix(arm.g, .35, dampness), .25, wet);
  vec3 c = albedo * light * arm.r;
  c += liveLight(vWorld, n, v, albedo, vec3(.04), rough, 0.) * contact * (1. - wet * .7);

  float fres = pow(1. - clamp(v.y, 0., 1.), 4.);
  vec2 suv = gl_FragCoord.xy / res;
  suv.y = 1. - suv.y;
  vec2 ruv = suv + vec2(n.x, n.z) * mix(.04, .22, wet);
  float blur = mix(mix(.85, .4, dampness), .06 + min(.3, length(slope)), wet);
  vec3 refl = mirrored(ruv, blur) * mirrorOn;
  float dryW = (.08 * gloss + dampness * .5) * (.3 + .7 * fres) * mix(1., .5, cabin) * mix(.6, 1.2, arm.r);
  vec3 smear = wet < .99 ? mix(refl, streak(ruv) * mirrorOn, .7) : refl;
  float wetW = .65 + .35 * fres;
  vec3 water = c * .35 + refl * wetW * mix(.6, 1., contact);
  c = mix(c + smear * dryW * contact, water, wet);
  gl_FragColor = vec4(safe(applyFog(c, vWorld)), 1.);
}`

interface Floor {
  mesh: Mesh
  shift: { value: number }
  mirrorOn: { value: number }
  fill(pools: readonly Pool[]): void
  splash(x: number, z: number, strength: number): boolean
}

export function createFloor(
  place: Place,
  light: Light,
  bakedOn: { value: number },
  mirrors: Mirrors,
  pools: readonly Pool[],
  sheen: number,
  slots = pools.length,
  inside = false,
): Floor {
  const { min, max, tile } = place.info.floor
  const rings = Array.from({ length: RINGS }, () => new Vector4(0, 0, -10, 0))
  const flood = { value: 0 }
  const shift = { value: 0 }
  const mirrorOn = { value: 1 }
  let next = 0
  const dawn = place.info.sky ? 1 : 0
  let held = pools
  const shapes = Array.from({ length: slots }, (_, i) => new Vector4(...(pools[i] ?? NO_POOL)))
  const material = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: floorShader(slots),
    uniforms: withLight(light, {
      colorMap: slot(place.floor.color),
      normalMap: slot(place.floor.normal),
      armMap: slot(place.floor.arm),
      metalMap: slot(place.metal.color),
      metalNormal: slot(place.metal.normal),
      metalArm: slot(place.metal.arm),
      lightBase: slot(place.floorLight.base),
      lightHall: slot(place.floorLight.hall),
      mirrorSharp: slot(mirrors.sharp),
      mirrorSoft: slot(mirrors.soft),
      mirrorWide: slot(mirrors.wide),
      rect: { value: new Vector4(min[0], min[1], max[0] - min[0], max[1] - min[1]) },
      pools: { value: shapes },
      rings: { value: rings },
      res: { value: mirrors.size },
      tile: { value: tile },
      flood,
      shift,
      bakedOn,
      mirrorOn,
      sheen: { value: sheen },
      dawnKey: { value: dawn },
      ragged: { value: dawn ? 1 : 0.45 },
      gloss: { value: dawn ? 1 : 0.25 },
    }),
  })
  const [near, far] = inside ? [SEAM, max[1]] : [min[1], SEAM]
  const geometry = new PlaneGeometry(max[0] - min[0], far - near)
  geometry.rotateX(-Math.PI / 2)
  const mesh = new Mesh(geometry, material)
  mesh.position.set((min[0] + max[0]) / 2, 0, (near + far) / 2)
  mesh.updateMatrix()
  mesh.matrixAutoUpdate = false
  mesh.layers.set(FLOOR_ONLY)
  return {
    mesh,
    shift,
    mirrorOn,
    fill(next) {
      held = next
      shapes.forEach((shape, i) => shape.set(...(next[i] ?? NO_POOL)))
      for (const ring of rings) ring.z = -10
    },
    splash(x, z, strength) {
      if (!isWet(x, z, held)) return false
      rings[next++ % RINGS].set(x, z, light.time.value, strength)
      return true
    },
  }
}
