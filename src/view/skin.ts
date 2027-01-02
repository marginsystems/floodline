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
#define WOUND_STEP .0012
varying vec3 vWorld, vNormal, vRest;
varying vec2 vUv;
uniform sampler2D colorMap, normalMap, armMap, dreadMap;
uniform vec3 low[6], high[6];
uniform vec3 factor, rimColor, glowColor;
uniform vec4 look, extra, part;
uniform vec2 span, stare;

void main(){
  vec4 tex = texture2D(colorMap, vUv);
  float cover = extra.w;
  if (part.z > 0.) cover *= clamp((tex.a - part.z) / max(fwidth(tex.a), 1e-3) + .5, 0., 1.);
  if (cover < .02) discard;
  vec3 albedo = tex.rgb * factor;
  vec3 t = texture2D(normalMap, vUv).xyz * 2. - 1.;
  vec3 arm = texture2D(armMap, vUv).rgb;
  float turn = look.z;
  float burn = 0.;
  float keep = .85;
  float shine = 1.;
  if (turn > 0.) {
    float blot = fbm(vRest.xy * 9. + vRest.z * 5.);
    float k = smoothstep(blot - .15, blot + .15, turn * 1.3 - .15);
    vec3 dread;
    if (part.x > .5) {
      vec4 mark = texture2D(dreadMap, vUv);
      vec2 slope = vec2(
        luma(texture2D(dreadMap, vUv + vec2(WOUND_STEP, 0.)).rgb) - luma(texture2D(dreadMap, vUv - vec2(WOUND_STEP, 0.)).rgb),
        luma(texture2D(dreadMap, vUv + vec2(0., WOUND_STEP)).rgb) - luma(texture2D(dreadMap, vUv - vec2(0., WOUND_STEP)).rgb));
      if (vUv.x > .2 && vUv.x < .33 && vUv.y > .86) mark.rgb *= vRest.x > 0. ? stare.x : stare.y;
      float raw = smoothstep(.1, .3, mark.r - mark.g * 1.6);
      dread = mark.rgb * 1.15;
      t = mix(t, normalize(vec3(t.xy * .7 + vec2(-slope.x, slope.y) * 1.6, t.z)), k);
      arm.rg = mix(arm.rg, vec2(1., mix(arm.g, .38, raw)), k);
      burn = k * (1. - mark.a) * 2.;
      keep = mix(.85, 1.2, k);
      shine = mix(1., smoothstep(.008, .07, luma(mark.rgb)), k);
    } else {
      dread = mix(vec3(luma(albedo)), albedo, .3) * vec3(.6, .62, .6) * (.45 + .7 * blot);
      float splash = fbm(vRest.xy * 24. + vRest.z * 17.);
      float soaked = smoothstep(.55, .68, abs(vRest.x) / pow(span.y / 1.8, 2.5) + .3 * (splash - .5));
      dread = mix(dread, vec3(.2, .004, .005) * (.35 + luma(albedo)), soaked * smoothstep(.25, .5, splash));
      keep = mix(.85, 1.1, k * soaked);
    }
    albedo = mix(albedo, dread, k);
  }
  albedo = max(mix(vec3(luma(albedo)), albedo, keep), 0.);
  vec3 g = normalize(vNormal) * (gl_FrontFacing ? 1. : -1.);
  vec3 n = perturb(g, vWorld, vUv, t, -1.);
  float metal = arm.b * part.y;
  float rough = steady(n, clamp(arm.g * part.w, .28, 1.));
  vec3 f0 = mix(vec3(.04), albedo, metal) * shine;
  albedo *= 1. - metal * .6;
  vec3 v = normalize(eye - vWorld);
  float h = clamp((vWorld.y - span.x) / span.y, 0., 1.);
  float up = smoothstep(.1, .85, h);
  vec3 light = mix(cubeAt(low, n), cubeAt(high, n), up);
  vec3 back = mix(cubeAt(low, -v), cubeAt(high, -v), up);
  float reached = mix(dusk(vWorld) * scallop(vWorld), 1., clamp(flash, 0., 1.));
  light *= reached * mix(1., mix(.5, 1.15, n.y * .5 + .5), gloom);
  back *= reached;
  float ground = mix(.5, 1.05, smoothstep(0., .75, h));
  float ao = mix(1., arm.r, .7);
  vec3 c = albedo * light * extra.x * mix(1., .62, gloom) * ground * ao;

  float m = beamMask(vWorld) * (1. + gloom * smoothstep(-2.8, -.8, vWorld.z));
  if (m > .002) {
    vec3 l = normalize(beamAt - vWorld);
    float wrap = clamp((dot(n, l) + .35) / 1.35, 0., 1.) * mix(1., beamLit(vWorld + g * .03), gloom);
    c += beamColor * m * extra.y * (albedo * wrap + spec(n, v, l, rough) * f0 * 1.5);
  }
  vec3 kd = keyAt - vWorld;
  vec3 kl = normalize(kd);
  float reach = key * 1.8 / (1. + dot(kd, kd) * .3);
  float lit = clamp((dot(n, kl) + .15) / 1.15, 0., 1.);
  float open = key > 0. ? mix(1., keyLit(vWorld + g * .025), gloom) : 1.;
  vec3 lobe = part.x > .5 ? pow(vec3(lit), vec3(1.5, 2., 2.2)) : vec3(lit * lit);
  c += hallTint * lampColor * reach * reached * open * mix(1., 1.6, gloom) * extra.y * ao * (albedo * lobe * .9 + spec(n, v, kl, rough) * f0 * mix(4., part.x > .5 ? 1.2 : 2.5, gloom));
  for (int i = 0; i < 2; i++) {
    vec3 ld = lampAt[i] - vWorld;
    float r2 = dot(ld, ld);
    vec3 ll = ld * inversesqrt(r2);
    float cone = smoothstep(.2, .75, ll.y) * gloom * lamps[i] * (1. - inside(vWorld));
    c += hallTint * lampColor * cone * 1.5 / (.6 + r2) * ao * (albedo * max(dot(n, ll), 0.) + spec(n, v, ll, rough) * f0 * 2.5);
  }

  float nv = clamp(dot(n, v), 0., 1.);
  float rim = pow(1. - nv, 3.);
  vec3 env = envAt(reflect(-v, n), rough);
  c += env / max(luma(env), .08) * luma(light) * (f0 + .25 * rim * shine) * (1. - rough * .8) * extra.x;
  c = c * (1. + mirrorPass * mix(.5, 1.1, gloom)) + albedo * mirrorPass * .06 * mix(1., reached, gloom);
  c = c / (1. + max(luma(c) - .5, 0.) * .8);
  c *= 1. - look.x;
  vec3 away = normalize(vec3(-v.x, .45, -v.z));
  float edge = pow(1. - clamp(dot(g, v), 0., 1.), 3.) * smoothstep(-.1, .6, dot(g, away));
  c += (min(back, vec3(1.2)) * .8 + rimColor * reached) * edge * extra.z * (.5 * shine + luma(albedo)) * ao;
  c += glowColor * rim * look.y;
  c += albedo * albedo * burn;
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

export function createSkin(light: Light, height: number, stare: readonly [number, number] = [1, 1]): Skin {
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
    stare: { value: new Vector2(...stare) },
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
