import { Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector4, type WebGLRenderTarget } from 'three'
import type { Assets } from './assets.ts'
import { COMMON, slot, withLight, type Light } from './light.ts'
import { isWet, POOLS } from './puddles.ts'
import { SHADING, VERTEX, type Shared } from './surface.ts'

const RINGS = 16

const FLOOR = `
${COMMON}
${SHADING}
varying vec3 vWorld, vNormal;
varying vec2 vUv, vUv1;
uniform sampler2D colorMap, normalMap, armMap, metalMap, metalNormal, metalArm, lightBase, lightHall, mirrorMap;
uniform vec4 rect, pools[${POOLS.length}], rings[${RINGS}];
uniform vec2 res;
uniform float tile, flood, shift, bakedOn, mirrorOn;

float edgeAt(vec2 p){
  float e = 9.;
  for (int i = 0; i < ${POOLS.length}; i++) e = min(e, length((p - pools[i].xy) / pools[i].zw));
  return e;
}

void main(){
  vec2 p = vWorld.xz;
  bool cabin = p.y > .06;
  vec3 g = vec3(0., 1., 0.);
  vec2 uv = cabin ? p * 1.6 : vec2(p.x, -p.y) / tile;
  vec3 albedo, arm, t;
  if (cabin) {
    albedo = vec3(dot(texture2D(metalMap, uv).rgb, vec3(.33))) * .55;
    arm = texture2D(metalArm, uv).rgb;
    t = texture2D(metalNormal, uv).xyz * 2. - 1.;
  } else {
    albedo = texture2D(colorMap, uv).rgb * .8;
    arm = texture2D(armMap, uv).rgb;
    t = texture2D(normalMap, uv).xyz * 2. - 1.;
  }
  float sill = 1. - smoothstep(.06, .07, abs(p.y));
  float groove = .5 + .5 * sin(p.y * 260.);
  albedo = mix(albedo, vec3(.12 + .1 * groove), sill);

  float lum = dot(albedo, vec3(.33));
  float edge = edgeAt(p) + (fbm(p * 1.7 + shift) - .55) * .7 + (fbm(p * 7.) - .5) * .18 - flood;
  edge += (arm.r - .8) * .3;
  if (cabin) edge += .25;
  float wet = (1. - smoothstep(.9, 1., edge)) * (1. - sill);
  float dampness = (1. - smoothstep(.95, 1.9, edge)) * (cabin ? .5 : 1.);
  albedo *= mix(1., .5, dampness) * mix(1., .6, wet);

  vec2 slope = vec2(0.);
  float foot = max(length(dFdx(p)), length(dFdy(p)));
  if (wet > .001) {
    slope = (vec2(noise(p * 9. + time * .4), noise(p * 9. - time * .35 + 5.)) - .5) * .006;
    for (int i = 0; i < ${RINGS}; i++) {
      vec4 w = rings[i];
      float age = time - w.z;
      if (age < 0. || age > 1.8) continue;
      vec2 d = p - w.xy;
      float r = length(d);
      float front = r - age * .55;
      if (front > .15 || front < -.6) continue;
      float k = 55.;
      float env = exp(-front * front * (front > 0. ? 160. : 14.)) * exp(-age * 2.2) * w.w;
      env *= 1. - smoothstep(1.2, 3., k * foot);
      slope += d / max(r, 1e-3) * cos(k * front) * env * .07;
    }
    slope *= 1. - smoothstep(.6, 1., edge);
  }
  vec3 dry = normalize(vec3(t.x, t.z, cabin ? -t.y : t.y));
  vec3 n = normalize(mix(dry, normalize(vec3(-slope.x, 1., -slope.y)), wet * .97));

  vec2 luv = (p - rect.xy) / rect.zw;
  vec3 base = decodeBase(texture2D(lightBase, luv).rgb) * baseLight(vWorld);
  vec3 hall = decodeHall(texture2D(lightHall, luv).rgb) * hallLight(vWorld);
  float shadeAmt = 1., contact = 1.;
  for (int i = 0; i < 2; i++) {
    vec4 c = casters[i];
    if (c.w <= 0.) continue;
    vec2 d = (p - c.xy) / vec2(.32, .22);
    contact *= 1. - .75 * c.w * exp(-dot(d, d));
  }
  if (!cabin) {
    float lz = lampZ.x;
    for (int i = 0; i < 4; i++) if (abs(lampZ[i] - p.y) < abs(lz - p.y)) lz = lampZ[i];
    shadeAmt = mix(.35, 1., castShadow(vWorld, vec3(.0, 2.7, lz + .35)));
  }
  vec3 light = (base + hall * shadeAmt) * bakedOn * contact + stormLight(vWorld) * .5;
  vec3 v = normalize(cameraPosition - vWorld);
  float rough = mix(mix(arm.g, .3, dampness), .06, wet);
  vec3 c = albedo * light * arm.r;
  c += liveLight(vWorld, n, v, albedo, vec3(.04), rough, 0.) * contact;

  float fres = pow(1. - clamp(v.y, 0., 1.), 4.);
  vec2 suv = gl_FragCoord.xy / res;
  suv.y = 1. - suv.y;
  vec2 bend = vec2(n.x, n.z) * mix(.05, .25, wet);
  vec2 ruv = clamp(suv + bend, .002, .998);
  vec3 refl = safe(texture2D(mirrorMap, ruv).rgb);
  if (wet < .99) {
    vec3 streak = vec3(0.);
    float spread = mix(.03, .018, dampness);
    float j = hash12(gl_FragCoord.xy);
    for (int i = 0; i < 10; i++) {
      float f = (float(i) + j) / 10.;
      float a = f * 40.;
      vec2 o = vec2(cos(a) * .25, sin(a)) * sqrt(f) * spread;
      streak += min(safe(texture2D(mirrorMap, clamp(ruv + o, .002, .998)).rgb), vec3(4.));
    }
    refl = mix(streak / 10., refl, wet);
  }
  refl *= mirrorOn;
  float dryW = (cabin ? .08 : .1 + dampness * .22) * (.3 + fres) * (1. - arm.g * .5) * (.6 + lum);
  float wetW = .62 + .38 * fres;
  float glint = min(1., length(slope) * 6.);
  glint *= glint;
  vec3 water = c * .45 + refl * wetW + (light + .02) * glint * .6;
  c = mix(c + refl * dryW * contact, water, wet);
  gl_FragColor = vec4(safe(applyFog(c, vWorld)), 1.);
}`

interface Floor {
  mesh: Mesh
  flood: { value: number }
  shift: { value: number }
  mirrorOn: { value: number }
  splash(x: number, z: number, strength: number): boolean
  update(): void
}

export function createFloor(
  assets: Assets,
  light: Light,
  shared: Shared,
  bakedOn: { value: number },
  reflection: WebGLRenderTarget,
): Floor {
  const { min, max, tile } = assets.info.floor
  const rings = Array.from({ length: RINGS }, () => new Vector4(0, 0, -10, 0))
  const res = new Vector2()
  const flood = { value: 0 }
  const shift = { value: 0 }
  const mirrorOn = { value: 1 }
  let next = 0
  const material = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FLOOR,
    uniforms: withLight(light, {
      ...shared,
      colorMap: slot(assets.floor.color),
      normalMap: slot(assets.floor.normal),
      armMap: slot(assets.floor.arm),
      metalMap: slot(assets.metal.color),
      metalNormal: slot(assets.metal.normal),
      metalArm: slot(assets.metal.arm),
      lightBase: slot(assets.floorLight.base),
      lightHall: slot(assets.floorLight.hall),
      mirrorMap: slot(reflection.texture),
      rect: { value: new Vector4(min[0], min[1], max[0] - min[0], max[1] - min[1]) },
      pools: { value: POOLS.map((pool) => new Vector4(...pool)) },
      rings: { value: rings },
      res: { value: res },
      tile: { value: tile },
      flood,
      shift,
      bakedOn,
      mirrorOn,
    }),
  })
  const geometry = new PlaneGeometry(max[0] - min[0], max[1] - min[1])
  geometry.rotateX(-Math.PI / 2)
  const mesh = new Mesh(geometry, material)
  mesh.position.set((min[0] + max[0]) / 2, 0, (min[1] + max[1]) / 2)
  return {
    mesh,
    flood,
    shift,
    mirrorOn,
    splash(x, z, strength) {
      if (!isWet(x, z)) return false
      rings[next++ % RINGS].set(x, z, light.time.value, strength)
      return true
    },
    update() {
      res.set(reflection.width, reflection.height)
    },
  }
}
