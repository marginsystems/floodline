import {
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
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
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js'
import type { Light, Uniforms } from './light.ts'
import { CONTACT, DOWN, FINISH, GRADE, SCREEN, SHAFTS, UP } from './post.ts'
import { picturesIn, type Oven } from './warm.ts'

export const MAIN_ONLY = 1
export const MIRROR_ONLY = 2
export const FLOOR_ONLY = 4

const GRADE_KEYS = ['exposure', 'focus', 'dread', 'fade', 'hurt', 'dawn', 'bloom', 'pull', 'rays'] as const

interface Lens {
  exposure: number
  focus: number
  dread: number
  fade: number
  hurt: number
  dawn: number
  bloom: number
  pull: number
  grain: number
  smooth: boolean
  centre: Vector2
  source: Vector2
  rays: number
  beyond: number
  contact: number
}

export interface Report {
  width: number
  height: number
  samples: number
  calls: number
  triangles: number
  renderer: string
}

export interface Mirrors {
  sharp: Texture
  soft: Texture
  wide: Texture
  size: Vector2
}

interface Optics {
  renderer: WebGLRenderer
  mirrors: Mirrors
  anisotropy: number
  lens: Lens
  plane: number
  oven: Oven
  draw(
    scene: Scene,
    camera: PerspectiveCamera,
    before: (renderer: WebGLRenderer) => void,
    reflecting?: (on: boolean) => void,
  ): void
  resize(camera: PerspectiveCamera): void
  report(): Report
  warmBatch(target: Object3D, roots: readonly Object3D[]): Promise<void>
  dropSpeck(): void
  dispose(): void
}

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

const sceneTarget = (samples: number): WebGLRenderTarget =>
  new WebGLRenderTarget(1, 1, { samples, type: HalfFloatType, depthTexture: new DepthTexture(1, 1, UnsignedIntType) })
const flatTarget = (): WebGLRenderTarget =>
  new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter })
const chain = (n: number): WebGLRenderTarget[] => Array.from({ length: n }, flatTarget)

export function createOptics(canvas: HTMLCanvasElement, light: Light): Optics {
  const renderer = new WebGLRenderer({
    canvas,
    powerPreference: 'high-performance',
    antialias: false,
    depth: false,
    stencil: false,
  })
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
  const reflection = new WebGLRenderTarget(1, 1, { samples, type: HalfFloatType })
  reflection.resolveDepthBuffer = false
  const target = sceneTarget(samples)
  const down = chain(5)
  const blur = down.slice(0, 4)
  const up = chain(4)
  const shafted = flatTarget()
  const nestled = flatTarget()
  const graded = flatTarget()
  const smoothed = flatTarget()
  const smaa = new SMAAPass()

  const threshold = { value: 1 }
  const karis = { value: 0 }
  const shrink = pass(DOWN, { threshold, karis })
  const under: IUniform<Texture | null> = { value: null }
  const grow = pass(UP, { under, spread: { value: 0.65 } })
  const lens: Lens = {
    exposure: 1,
    focus: 6,
    dread: 0,
    fade: 1,
    hurt: 0,
    dawn: 0,
    bloom: 0.5,
    pull: 0.7,
    grain: 0.022,
    smooth: true,
    centre: new Vector2(0.5, 0.52),
    source: new Vector2(0.5, 0.5),
    rays: 0,
    beyond: 10,
    contact: 1,
  }
  const grade = {
    frame: { value: target.texture },
    depth: { value: target.depthTexture },
    glow: { value: up[0].texture },
    shafts: { value: shafted.texture },
    contact: { value: nestled.texture },
    grounded: { value: 1 },
    rays: { value: 0 },
    pixel: { value: new Vector2() },
    clip: { value: new Vector2() },
    centre: { value: lens.centre },
    exposure: { value: 1 },
    focus: { value: 6 },
    dread: { value: 0 },
    fade: { value: 1 },
    hurt: { value: 0 },
    dawn: { value: 0 },
    bloom: { value: 0.5 },
    pull: { value: 0.7 },
    time: light.time,
  }
  const tone = pass(GRADE, grade)
  const beyond = { value: 10 }
  const shaft = pass(SHAFTS, {
    depth: grade.depth,
    clip: grade.clip,
    origin: { value: lens.source },
    reach: { value: 0.7 },
    beyond,
  })
  const cone = { value: new Vector2(1, 1) }
  const nestle = pass(CONTACT, { depth: grade.depth, clip: grade.clip, cone })
  const grain = { value: 0 }
  const split = { value: 0 }
  const finish = pass(FINISH, { time: light.time, grain, split })
  const quad = new Mesh(new PlaneGeometry(2, 2), finish.material)
  quad.frustumCulled = false
  quad.updateMatrix()
  quad.matrixAutoUpdate = false
  const screen = new Scene()
  screen.add(quad)
  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const mirror = new PerspectiveCamera()
  const dir = new Vector3()
  const size = new Vector2(1, 1)
  let calls = 0
  let triangles = 0
  let lastW = 0
  let lastH = 0

  const run = (step: Pass, from: WebGLRenderTarget, to: WebGLRenderTarget | null): void => {
    step.source.value = from.texture
    step.texel.value.set(1 / from.width, 1 / from.height)
    quad.material = step.material
    renderer.setRenderTarget(to)
    renderer.render(screen, flat)
  }
  const halve = (levels: WebGLRenderTarget[], from: WebGLRenderTarget, cut: number): void => {
    for (let i = 0; i < levels.length; i++) {
      threshold.value = i === 0 ? cut : 0
      karis.value = i === 0 ? 1 : 0
      run(shrink, i === 0 ? from : levels[i - 1], levels[i])
    }
  }
  const fit = (t: WebGLRenderTarget, w: number, h: number, shift: number): void =>
    t.setSize(Math.max(1, w >> shift), Math.max(1, h >> shift))

  let speck: WebGLRenderTarget | null = sceneTarget(samples)
  const booth = new PerspectiveCamera()
  booth.layers.enableAll()
  const room = new Scene()
  const offstage = <T>(work: () => T): T => {
    renderer.setRenderTarget(speck)
    const made = work()
    renderer.setRenderTarget(null)
    return made
  }
  const dropSpeck = (): void => {
    if (!speck) return
    speck.depthTexture?.dispose()
    speck.dispose()
    speck = null
  }
  const oven: Oven = {
    async compile(root) {
      if (!speck) return
      await offstage(() => renderer.compileAsync(root, booth, room))
    },
    upload: (map) => renderer.initTexture(map),
    touch(object) {
      if (!speck) return
      const { visible, frustumCulled } = object
      Object.assign(object, { visible: true, frustumCulled: false })
      offstage(() => renderer.render(object, booth))
      Object.assign(object, { visible, frustumCulled })
    },
    sky(map) {
      if (!speck) return
      room.background = map
      offstage(() => renderer.render(room, booth))
      room.background = null
    },
  }

  const optics: Optics = {
    renderer,
    oven,
    mirrors: { sharp: reflection.texture, soft: blur[1].texture, wide: blur[3].texture, size },
    anisotropy: Math.min(16, renderer.capabilities.getMaxAnisotropy()),
    lens,
    plane: 0,
    draw(scene, camera, before, reflecting) {
      renderer.info.reset()
      before(renderer)
      camera.updateMatrixWorld()
      mirror.copy(camera, false)
      mirror.layers.set(0)
      mirror.layers.enable(MIRROR_ONLY)
      mirror.position.y = 2 * optics.plane - camera.position.y
      camera.getWorldDirection(dir)
      dir.y = -dir.y
      mirror.up.setFromMatrixColumn(camera.matrixWorld, 1)
      mirror.up.x = -mirror.up.x
      mirror.up.z = -mirror.up.z
      mirror.lookAt(dir.add(mirror.position))
      light.mirrorPass.value = 1
      reflecting?.(true)
      renderer.setRenderTarget(reflection)
      renderer.render(scene, mirror)
      reflecting?.(false)
      light.mirrorPass.value = 0
      halve(blur, reflection, 0)
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      calls = renderer.info.render.calls
      triangles = renderer.info.render.triangles
      halve(down, target, 0.8 / lens.exposure)
      for (let i = up.length - 1; i >= 0; i--) {
        under.value = down[i].texture
        run(grow, i === up.length - 1 ? down[i + 1] : up[i + 1], up[i])
      }
      grade.clip.value.set(camera.near, camera.far)
      const half = Math.tan((camera.fov * Math.PI) / 360)
      cone.value.set(half * camera.aspect, half)
      grade.grounded.value = lens.contact
      if (lens.contact > 0) run(nestle, target, nestled)
      beyond.value = lens.beyond
      if (lens.rays > 0.01) run(shaft, down[1], shafted)
      for (const name of GRADE_KEYS) grade[name].value = lens[name]
      run(tone, target, graded)
      let last = graded
      if (lens.smooth) {
        smaa.render(renderer, smoothed, graded, 0, false)
        last = smoothed
      }
      grain.value = lens.grain * (1 + lens.dread) * lens.fade
      split.value = Math.max(0, lens.dread - 0.7) * 0.03 + lens.hurt * 0.005
      run(finish, last, null)
    },
    resize(camera) {
      const ratio = Math.min(window.devicePixelRatio, 2)
      const w = Math.max(1, Math.round(canvas.clientWidth * ratio))
      const h = Math.max(1, Math.round(canvas.clientHeight * ratio))
      const aspect = w / h
      if (w === lastW && h === lastH) {
        if (camera.aspect !== aspect) {
          camera.aspect = aspect
          camera.updateProjectionMatrix()
        }
        return
      }
      lastW = w
      lastH = h
      renderer.setPixelRatio(1)
      renderer.setSize(w, h, false)
      target.setSize(w * scale, h * scale)
      reflection.setSize(w * scale, h * scale)
      size.set(w * scale, h * scale)
      down.forEach((t, i) => fit(t, w, h, i + 1))
      up.forEach((t, i) => fit(t, w, h, i + 1))
      fit(shafted, w, h, 2)
      fit(nestled, w, h, 1)
      graded.setSize(w, h)
      smoothed.setSize(w, h)
      smaa.setSize(w, h)
      grade.pixel.value.set(1 / w, 1 / h)
      camera.aspect = aspect
      camera.updateProjectionMatrix()
    },
    report() {
      const info = gl.getExtension('WEBGL_debug_renderer_info')
      const name: unknown = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
      return { width: target.width, height: target.height, samples, calls, triangles, renderer: String(name) }
    },
    async warmBatch(target, roots) {
      if (!speck) return
      for (const map of picturesIn(roots)) renderer.initTexture(map)
      const saved: { node: Object3D; visible: boolean; frustumCulled: boolean }[] = []
      for (const root of roots)
        root.traverse((node) => {
          saved.push({ node, visible: node.visible, frustumCulled: node.frustumCulled })
          node.visible = true
          node.frustumCulled = false
        })
      try {
        await offstage(() => renderer.compileAsync(target, booth, target instanceof Scene ? undefined : room))
        offstage(() => renderer.render(target, booth))
      } finally {
        for (const item of saved) {
          item.node.visible = item.visible
          item.node.frustumCulled = item.frustumCulled
        }
      }
    },
    dropSpeck,
    dispose() {
      target.depthTexture?.dispose()
      target.dispose()
      reflection.dispose()
      for (const t of down) t.dispose()
      for (const t of up) t.dispose()
      shafted.dispose()
      nestled.dispose()
      graded.dispose()
      smoothed.dispose()
      smaa.dispose()
      dropSpeck()
      quad.geometry.dispose()
      shrink.material.dispose()
      grow.material.dispose()
      tone.material.dispose()
      shaft.material.dispose()
      nestle.material.dispose()
      finish.material.dispose()
      renderer.dispose()
    },
  }
  return optics
}
