import {
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  UnsignedIntType,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  type IUniform,
  type Object3D,
  type Texture,
} from 'three'
import type { Light, Uniforms } from './light.ts'

export const MAIN_ONLY = 1
export const MIRROR_ONLY = 2

interface Lens {
  exposure: number
  focus: number
  dread: number
  fade: number
  hurt: number
  dawn: number
}

export interface Report {
  width: number
  height: number
  samples: number
  calls: number
  triangles: number
  renderer: string
}

interface Optics {
  reflection: WebGLRenderTarget
  anisotropy: number
  lens: Lens
  draw(scene: Scene, camera: PerspectiveCamera, hidden: Object3D): void
  resize(camera: PerspectiveCamera): void
  report(): Report
}

const SCREEN = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`

const BRIGHT = `
varying vec2 vUv; uniform sampler2D source; uniform vec2 texel; uniform float threshold;
void main(){
  vec3 c = vec3(0.);
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i == 0 || i == 3 ? -1. : 1., i < 2 ? -1. : 1.) * texel;
    c += clamp(texture2D(source, vUv + o).rgb, 0., 16.);
  }
  c *= .25;
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * max(l - threshold, 0.) / max(l, 1e-4), 1.);
}`

const BLUR = `
varying vec2 vUv; uniform sampler2D source; uniform vec2 texel;
void main(){
  vec3 c = texture2D(source, vUv).rgb * .227;
  c += (texture2D(source, vUv + texel * 1.385).rgb + texture2D(source, vUv - texel * 1.385).rgb) * .316;
  c += (texture2D(source, vUv + texel * 3.231).rgb + texture2D(source, vUv - texel * 3.231).rgb) * .0703;
  gl_FragColor = vec4(c, 1.);
}`

const GRADE = `
varying vec2 vUv;
uniform sampler2D frame, depth, glowA, glowB;
uniform vec2 pixel, clip;
uniform float exposure, focus, dread, fade, hurt, dawn, time;

vec3 aces(vec3 c){
  c *= exposure / .6;
  c = mat3(.59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777) * c;
  c = (c * (c + .0245786) - .000090537) / (c * (.983729 * c + .4329510) + .238081);
  return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * c, 0., 1.);
}
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float dist(vec2 uv){ float z = texture2D(depth, uv).x; return clip.x * clip.y / mix(clip.y, clip.x, z); }

void main(){
  vec2 p = vUv - .5;
  float r = dot(p, p);
  vec2 q = .5 + p * (.975 + .05 * r);
  q.x += max(dread - .6, 0.) * .01 * sin(q.y * 40. + time * 30.) * step(.8, hash(vec2(floor(q.y * 30.), floor(time * 12.))));
  float d = dist(q);
  float blur = smoothstep(focus * 1.8, focus * 5., d) * 1.6 + (1. - smoothstep(.35, .9, d)) * 2. + max(dread - .6, 0.) * 3.;
  blur *= pixel.y * 1080.;
  vec2 split = p * r * (.008 + dread * .02 + hurt * .06);
  vec3 c = vec3(texture2D(frame, q + split).r, texture2D(frame, q).g, texture2D(frame, q - split).b);
  if (blur > .3) {
    vec3 sum = c;
    for (int i = 0; i < 8; i++) {
      float f = float(i) + .5;
      vec2 o = vec2(cos(f * 2.4), sin(f * 2.4)) * sqrt(f / 8.) * blur / 1080. * vec2(pixel.x / pixel.y, 1.);
      sum += texture2D(frame, q + o).rgb;
    }
    c = sum / 9.;
  }
  c += texture2D(glowA, q).rgb * .35 + texture2D(glowB, q).rgb * .55;
  c = aces(c);
  float l = dot(c, vec3(.2126, .7152, .0722));
  c = mix(vec3(l), c, .82 - dread * .3 + dawn * .2);
  c *= mix(vec3(.94, 1., 1.06), vec3(1.05, 1., .94), smoothstep(.05, .6, l) + dawn * .5);
  c = mix(c, vec3(l * 1.3, l * .3, l * .25), hurt * .45);
  float edge = smoothstep(.08, .62 - dread * .15, r * 1.25);
  c *= 1. - edge * (.62 + dread * .3);
  c += vec3(.25, 0., 0.) * edge * hurt;
  c *= fade;
  c = pow(max(c, 0.), vec3(1. / 2.2));
  c += (hash(gl_FragCoord.xy + fract(time) * 917.) - .5) * (.025 + dread * .03) * fade;
  gl_FragColor = vec4(c, 1.);
}`

interface Pass {
  material: ShaderMaterial
  source: IUniform<Texture | null>
  texel: IUniform<Vector2>
}

function pass(fragmentShader: string, extra: Uniforms = {}): Pass {
  const source: IUniform<Texture | null> = { value: null }
  const texel: IUniform<Vector2> = { value: new Vector2() }
  const material = new ShaderMaterial({
    vertexShader: SCREEN,
    fragmentShader,
    uniforms: { source, texel, ...extra },
    depthTest: false,
    depthWrite: false,
  })
  return { material, source, texel }
}

function small(): WebGLRenderTarget {
  return new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter })
}

export function createOptics(canvas: HTMLCanvasElement, light: Light): Optics {
  const renderer = new WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: false })
  renderer.info.autoReset = false
  const gl = renderer.getContext()
  let supported = false
  if (gl instanceof WebGL2RenderingContext)
    supported = [gl.RGBA16F, gl.DEPTH_COMPONENT24].every((format) => {
      const counts: unknown = gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES)
      return counts instanceof Int32Array && counts.includes(4)
    })
  const samples = supported ? 4 : 0
  const scale = supported ? 1 : 2
  const reflection = new WebGLRenderTarget(1, 1, {
    samples,
    type: HalfFloatType,
  })
  reflection.resolveDepthBuffer = false
  const target = new WebGLRenderTarget(1, 1, {
    samples,
    type: HalfFloatType,
    depthTexture: new DepthTexture(1, 1, UnsignedIntType),
  })
  const [a1, a2, b1, b2] = [small(), small(), small(), small()]
  const threshold = { value: 1 }
  const bright = pass(BRIGHT, { threshold })
  const keep = pass(BRIGHT, { threshold: { value: 0 } })
  const blur = pass(BLUR)
  const lens: Lens = { exposure: 1, focus: 6, dread: 0, fade: 1, hurt: 0, dawn: 0 }
  const grade = {
    frame: { value: target.texture },
    depth: { value: target.depthTexture },
    glowA: { value: a1.texture },
    glowB: { value: b1.texture },
    pixel: { value: new Vector2() },
    clip: { value: new Vector2() },
    exposure: { value: 1 },
    focus: { value: 6 },
    dread: { value: 0 },
    fade: { value: 1 },
    hurt: { value: 0 },
    dawn: { value: 0 },
    time: light.time,
  }
  const finish = new ShaderMaterial({
    vertexShader: SCREEN,
    fragmentShader: GRADE,
    uniforms: grade,
    depthTest: false,
    depthWrite: false,
  })
  const quad = new Mesh(new PlaneGeometry(2, 2), finish)
  quad.frustumCulled = false
  const screen = new Scene()
  screen.add(quad)
  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const mirror = new PerspectiveCamera()
  const dir = new Vector3()
  const clips = [new Plane(new Vector3(0, 1, 0), 0.002)]
  const none: Plane[] = []
  let calls = 0
  let triangles = 0

  const run = (step: Pass, from: WebGLRenderTarget, to: WebGLRenderTarget, x: number, y: number): void => {
    step.source.value = from.texture
    step.texel.value.set(x / from.width, y / from.height)
    quad.material = step.material
    renderer.setRenderTarget(to)
    renderer.render(screen, flat)
  }

  return {
    reflection,
    anisotropy: Math.min(16, renderer.capabilities.getMaxAnisotropy()),
    lens,
    draw(scene, camera, hidden) {
      renderer.info.reset()
      camera.updateMatrixWorld()
      mirror.copy(camera, false)
      mirror.layers.set(0)
      mirror.layers.enable(MIRROR_ONLY)
      mirror.position.y = -camera.position.y
      camera.getWorldDirection(dir)
      dir.y = -dir.y
      mirror.up.setFromMatrixColumn(camera.matrixWorld, 1)
      mirror.up.x = -mirror.up.x
      mirror.up.z = -mirror.up.z
      mirror.lookAt(dir.add(mirror.position))
      const visible = hidden.visible
      try {
        hidden.visible = false
        light.mirrorPass.value = 1
        renderer.clippingPlanes = clips
        renderer.setRenderTarget(reflection)
        renderer.render(scene, mirror)
      } finally {
        hidden.visible = visible
        light.mirrorPass.value = 0
        renderer.clippingPlanes = none
      }
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      calls = renderer.info.render.calls
      triangles = renderer.info.render.triangles
      threshold.value = 0.9 / lens.exposure
      run(bright, target, a1, 1, 1)
      run(blur, a1, a2, 1, 0)
      run(blur, a2, a1, 0, 1)
      run(keep, a1, b1, 1, 1)
      run(blur, b1, b2, 1.5, 0)
      run(blur, b2, b1, 0, 1.5)
      grade.clip.value.set(camera.near, camera.far)
      grade.exposure.value = lens.exposure
      grade.focus.value = lens.focus
      grade.dread.value = lens.dread
      grade.fade.value = lens.fade
      grade.hurt.value = lens.hurt
      grade.dawn.value = lens.dawn
      quad.material = finish
      renderer.setRenderTarget(null)
      renderer.render(screen, flat)
    },
    resize(camera) {
      const ratio = Math.min(window.devicePixelRatio, 2)
      const w = Math.max(1, Math.round(canvas.clientWidth * ratio))
      const h = Math.max(1, Math.round(canvas.clientHeight * ratio))
      renderer.setPixelRatio(1)
      renderer.setSize(w, h, false)
      target.setSize(w * scale, h * scale)
      reflection.setSize(w * scale, h * scale)
      for (const t of [a1, a2]) t.setSize(Math.max(1, w >> 2), Math.max(1, h >> 2))
      for (const t of [b1, b2]) t.setSize(Math.max(1, w >> 4), Math.max(1, h >> 4))
      grade.pixel.value.set(1 / w, 1 / h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    },
    report() {
      const info = gl.getExtension('WEBGL_debug_renderer_info')
      const name: unknown = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
      return { width: target.width, height: target.height, samples, calls, triangles, renderer: String(name) }
    },
  }
}
