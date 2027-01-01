import {
  Color,
  DoubleSide,
  ShaderMaterial,
  Vector2,
  Vector4,
  type MeshStandardMaterial,
  type Texture,
  type Vector3,
} from 'three'
import { COMMON, slot, withLight, type Light } from './light.ts'
import { SHADING } from './shading.ts'
import { cubeSlots, plain } from './surface.ts'

const VERT = `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
uniform float rise;
varying vec3 vWorld, vNormal, vRest;
varying vec2 vUv;
void main(){
  #include <beginnormal_vertex>
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  vRest = position;
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  vec4 w = modelMatrix * vec4(transformed, 1.);
  vWorld = w.xyz - vec3(0., rise, 0.);
  vNormal = normalize(mat3(modelMatrix) * objectNormal);
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

const FRAG = `
${COMMON}
${SHADING}
varying vec3 vWorld, vNormal, vRest;
varying vec2 vUv;
uniform sampler2D colorMap, normalMap, armMap, dreadMap;
uniform vec3 low[6], high[6];
uniform vec3 factor, rimColor, glowColor;
uniform vec4 look, extra, part;
uniform vec2 span;

void main(){
  vec4 tex = texture2D(colorMap, vUv);
  float cover = extra.w;
  if (part.z > 0.) cover *= clamp((tex.a - part.z) / max(fwidth(tex.a), 1e-3) + .5, 0., 1.);
  if (cover < .02) discard;
  vec3 albedo = tex.rgb * factor;
  float turn = look.z;
  if (turn > 0.) {
    float blot = fbm(vRest.xy * 9. + vRest.z * 5.);
    float k = smoothstep(blot - .15, blot + .15, turn * 1.3 - .15);
    vec3 dread = part.x > .5 ? texture2D(dreadMap, vUv).rgb * 1.15 : mix(vec3(luma(albedo)), albedo, .3) * vec3(.6, .62, .6) * (.45 + .7 * blot);
    albedo = mix(albedo, dread, k);
  }
  albedo = mix(vec3(luma(albedo)), albedo, .85);
  vec3 g = normalize(vNormal) * (gl_FrontFacing ? 1. : -1.);
  vec3 t = texture2D(normalMap, vUv).xyz * 2. - 1.;
  vec3 n = perturb(g, vWorld, vUv, t, -1.);
  vec3 arm = texture2D(armMap, vUv).rgb;
  float metal = arm.b * part.y;
  float rough = steady(n, clamp(arm.g * part.w, .28, 1.));
  vec3 f0 = mix(vec3(.04), albedo, metal);
  albedo *= 1. - metal * .6;
  vec3 v = normalize(eye - vWorld);
  float h = clamp((vWorld.y - span.x) / span.y, 0., 1.);
  float up = smoothstep(.1, .85, h);
  vec3 light = mix(cubeAt(low, n), cubeAt(high, n), up);
  vec3 back = mix(cubeAt(low, -v), cubeAt(high, -v), up);
  float ground = mix(.5, 1.05, smoothstep(0., .75, h));
  float ao = mix(1., arm.r, .7);
  vec3 c = albedo * light * extra.x * ground * ao;

  float m = beamMask(vWorld);
  if (m > .002) {
    vec3 l = normalize(beamAt - vWorld);
    float wrap = clamp((dot(n, l) + .35) / 1.35, 0., 1.);
    c += beamColor * m * extra.y * (albedo * wrap + spec(n, v, l, rough) * f0 * 1.5);
  }
  vec3 kd = keyAt - vWorld;
  vec3 kl = normalize(kd);
  float reach = key * 1.8 / (1. + dot(kd, kd) * .3);
  float lit = clamp((dot(n, kl) + .15) / 1.15, 0., 1.);
  c += hallTint * lampColor * reach * extra.y * ao * (albedo * lit * lit * .9 + spec(n, v, kl, rough) * f0 * 4.);

  float nv = clamp(dot(n, v), 0., 1.);
  float rim = pow(1. - nv, 3.);
  vec3 env = envAt(reflect(-v, n), rough);
  c += env / max(luma(env), .08) * luma(light) * (f0 + .25 * rim) * (1. - rough * .8) * extra.x;
  c = c * (1. + mirrorPass * .5) + albedo * mirrorPass * .06;
  c = c / (1. + max(luma(c) - .5, 0.) * .8);
  c *= 1. - look.x;
  vec3 away = normalize(vec3(-v.x, .45, -v.z));
  float edge = pow(1. - clamp(dot(g, v), 0., 1.), 3.) * smoothstep(-.1, .6, dot(g, away));
  c += (min(back, vec3(1.2)) * .8 + rimColor) * edge * extra.z * (.5 + luma(albedo)) * ao;
  c += glowColor * rim * look.y;
  if (look.y > .8) c = mix(c, c * vec3(1.8, .5, .45) + glowColor * .08, .8);
  c = mix(applyFog(c, vWorld), c, .35 + look.x * .5);
  gl_FragColor = vec4(safe(c), cover);
}`

export interface Look {
  low: Vector3[]
  high: Vector3[]
  look: Vector4
  extra: Vector4
  rim: Color
  glow: Color
}

interface Skin extends Look {
  material(source: MeshStandardMaterial, dread: Texture | null): ShaderMaterial
}

const white = plain(255, 255, 255)
const level = plain(128, 128, 255)
const matte = plain(255, 170, 0)

export function createSkin(light: Light, height: number): Skin {
  const low = cubeSlots()
  const high = cubeSlots()
  const look = new Vector4()
  const extra = new Vector4(1, 1, 1, 1)
  const rim = new Color(0, 0, 0)
  const glow = new Color(1, 0.15, 0.08)
  const own = {
    low: { value: low },
    high: { value: high },
    look: { value: look },
    extra: { value: extra },
    rimColor: { value: rim },
    glowColor: { value: glow },
    span: { value: new Vector2(0, height) },
  }
  return {
    low,
    high,
    look,
    extra,
    rim,
    glow,
    material(source, dread) {
      const head = source.name.endsWith('_head') && dread !== null
      const hair = source.alphaTest > 0 || source.transparent
      const arm = source.roughnessMap
      return new ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        side: hair ? DoubleSide : source.side,
        alphaToCoverage: true,
        uniforms: withLight(light, {
          ...own,
          colorMap: slot(source.map ?? white),
          normalMap: slot(source.normalMap ?? level),
          armMap: slot(arm ?? matte),
          dreadMap: slot(dread ?? white),
          factor: { value: source.color },
          part: {
            value: new Vector4(
              head ? 1 : 0,
              arm ? source.metalness : 0,
              hair ? source.alphaTest || 0.4 : 0,
              arm ? source.roughness : 1,
            ),
          },
        }),
      })
    },
  }
}
