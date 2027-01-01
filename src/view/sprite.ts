import { Color, DoubleSide, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector4, type Vector3 } from 'three'
import type { Sprite } from './assets.ts'
import { COMMON, slot, withLight, type Light } from './light.ts'
import { cubeSlots } from './surface.ts'

const VERT = `
varying vec2 vUv;
varying vec3 vWorld;
void main(){
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

const FRAG = `
${COMMON}
varying vec2 vUv;
varying vec3 vWorld;
uniform sampler2D colorMap, shapeMap;
uniform vec3 cube[6];
uniform vec4 body;
uniform vec4 warp;
uniform vec4 look;
uniform vec4 extra;
uniform vec2 head;
uniform vec3 rimColor, glowColor;

vec2 cell(vec2 uv, float f){ return vec2((clamp(uv.x, .002, .998) + f) / 3., clamp(uv.y, .002, .998)); }

vec2 bend(vec2 uv){
    vec2 q = (uv - .5) * vec2(1.6, 1.4) + vec2(.5, .7);
  float gait = body.y, amp = body.z;
  float side = sin(gait);
  float low = 1. - smoothstep(.05, .5, q.y);
  float lr = smoothstep(-.12, .12, q.x - .5) * 2. - 1.;
  q.y -= max(side * lr, 0.) * .035 * low * amp;
  q.x -= lr * .012 * low * amp * side * lr;
  q.x -= side * .018 * amp * smoothstep(.2, .9, q.y);
  float arms = smoothstep(.12, .25, abs(q.x - .5)) * smoothstep(.35, .5, q.y) * (1. - smoothstep(.7, .8, q.y));
  q.y += side * lr * .02 * arms * amp;

  float st = warp.y;
  if (st > 0.) {
    float k = .62;
    float y = q.y;
    float ext = st * .16;
    if (y > k) q.y = y < k + ext ? k + (y - k) * .08 : y - ext * .92;
    float reach = smoothstep(.1, .22, abs(q.x - .5));
    float hang = 1. - smoothstep(.45, .78, q.y);
    q.y += reach * hang * st * .16;
    q.x = .5 + (q.x - .5) * (1. + st * .25 * smoothstep(.3, .7, q.y));
  }
  float glitch = warp.z;
  if (glitch > 0.) {
    float row = floor(q.y * 28.);
    float tick = floor(time * 18.);
    float h = hash12(vec2(row, tick));
    q.x += (h - .5) * .25 * glitch * step(.6, h);
  }
  q.x += sin(q.y * 9. + time * 5.) * .006 * warp.w;
  return q;
}

void main(){
  vec2 q = bend(vUv);
  if (warp.x != 0.) {
    vec2 k = vec2(body.w, 1.);
    vec2 pivot = vec2(head.x, head.y - .065);
    vec2 d = (q - pivot) * k;
    float a = warp.x;
    vec2 r = mat2(cos(a), -sin(a), sin(a), cos(a)) * d;
    vec2 hq = pivot + r / k;
    bool inHead = r.y > .0 && abs(r.x) < .09 && hq.y < 1. && hq.x > 0. && hq.x < 1.;
    if (inHead && texture2D(colorMap, cell(hq, body.x)).a > .4) q = hq;
    else if (d.y > .012 && abs(d.x) < .1) discard;
  }
  if (q.x < 0. || q.x > 1. || q.y < 0. || q.y > 1.) discard;
  float f = body.x;
  float turn = look.z;
  if (turn > 0. && turn < 1.) {
    float n = fbm(q * vec2(6., 10.) + time * .5);
    if (n < turn * 1.3 - .15) f = 2.;
  } else if (turn >= 1.) f = 2.;
  vec2 at = cell(q, f);
  vec4 tex = texture2D(colorMap, at);
  float alpha = smoothstep(.3, .7, tex.a) * look.w;
  if (alpha < .02) discard;
  vec3 shape = texture2D(shapeMap, at).rgb;
  vec2 s = shape.xy * 2. - 1.;
  vec3 n = normalize(vec3(s * 1.3, sqrt(max(1. - dot(s, s), .05))));
  vec3 w = n * n;
  vec3 light = w.x * (n.x > 0. ? cube[0] : cube[1]) + w.y * (n.y > 0. ? cube[2] : cube[3]) + w.z * cube[4];
  light += cube[2] * .25;
  vec3 albedo = tex.rgb;
  float l = dot(albedo, vec3(.3, .6, .1));
  albedo = mix(vec3(l), albedo, .75);
  float height = mix(.65, 1.1, smoothstep(0., .9, q.y));
  vec3 c = albedo * light * height * extra.x;
  float m = beamMask(vWorld);
  vec3 L = normalize(beamAt - vWorld);
  c += albedo * beamColor * m * 2.2 * max(dot(n, L), 0.);
  c += albedo * extra.y;
  c *= 1. - look.x;
  float rim = smoothstep(.25, .9, shape.z);
  vec3 back = min(cube[5], vec3(.6)) * .35 + rimColor;
  c += back * rim * (.15 + .85 * smoothstep(-.2, .8, n.y)) * extra.z * (.4 + l);
  c += glowColor * rim * look.y;
  if (look.y > .3 && mirrorPass > .5) c = mix(c, c * vec3(1.6, .5, .45), .8);

  if (extra.w > 0.) {
    vec2 d = (q - head) * vec2(body.w, 1.);
    d.y += .004;
    d.x = abs(d.x) - .017;
    float e = length(d * vec2(1., 1.5));
    c += glowColor * extra.w * ((1. - smoothstep(.004, .011, e)) * 6. + exp(-e * 60.) * .6);
  }
  c = mix(applyFog(c, vWorld), c, .5 + look.x * .4);
  gl_FragColor = vec4(safe(c), alpha);
}`

export interface Figure {
  mesh: Mesh
  cube: Vector3[]
  body: Vector4
  warp: Vector4
  look: Vector4
  extra: Vector4
  head: Vector2
  rim: Color
  glow: Color
  wear(sprite: Sprite): void
  size(height: number, frame: number): { width: number; height: number }
}

const geometry = new PlaneGeometry(1.6, 1.4)
geometry.translate(0, 0.7, 0)

export function createFigure(light: Light): Figure {
  const cube = cubeSlots()
  const colorMap = slot(null)
  const shapeMap = slot(null)
  const body = new Vector4(0, 0, 1, 0.54)
  const warp = new Vector4()
  const look = new Vector4(0, 0, 0, 1)
  const extra = new Vector4(1, 0, 1, 0)
  const head = new Vector2(0.5, 0.88)
  const rim = new Color(0, 0, 0)
  const glow = new Color(1, 0.15, 0.08)
  const material = new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: DoubleSide,
    alphaToCoverage: true,
    uniforms: withLight(light, {
      colorMap,
      shapeMap,
      cube: { value: cube },
      body: { value: body },
      warp: { value: warp },
      look: { value: look },
      extra: { value: extra },
      head: { value: head },
      rimColor: { value: rim },
      glowColor: { value: glow },
    }),
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  let worn: Sprite | null = null
  return {
    mesh,
    cube,
    body,
    warp,
    look,
    extra,
    head,
    rim,
    glow,
    wear(sprite) {
      worn = sprite
      colorMap.value = sprite.color
      shapeMap.value = sprite.shape
      body.w = sprite.aspect
    },
    size(height, frame) {
      const h = height * (worn?.scale[frame] ?? 1)
      const w = h * body.w
      mesh.scale.set(w, h, 1)
      const spot = worn?.head[frame] ?? [0.5, 0.88]
      head.set(spot[0], spot[1])
      return { width: w, height: h }
    },
  }
}
