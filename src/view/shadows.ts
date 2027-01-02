import {
  DepthTexture,
  Matrix4,
  DoubleSide,
  MeshDepthMaterial,
  NearestFilter,
  PerspectiveCamera,
  RedFormat,
  UnsignedIntType,
  Vector3,
  WebGLRenderTarget,
  type Scene,
  type WebGLRenderer,
} from 'three'
import type { Light } from './light.ts'

export const CASTER_LAYER = 3
const SIZE = 1024

const PCF_TAPS = Array.from({ length: 12 }, (_, i) => {
  const f = i + 0.5
  const r = Math.sqrt(f / 12)
  const a = f * 2.39996
  return `lit += step(z, texture2D(map, q.xy + vec2(${(Math.cos(a) * r).toFixed(6)}, ${(Math.sin(a) * r).toFixed(6)}) * s).r);`
}).join('\n  ')

export const SHADOWS = `
uniform sampler2D beamShadow, keyShadow;
uniform mat4 beamMatrix, keyMatrix;
float pcf(sampler2D map, mat4 m, vec3 p, float spread){
  vec4 c = m * vec4(p, 1.);
  if (c.w <= 0.) return 1.;
  vec3 q = c.xyz / c.w * .5 + .5;
  if (q.x < 0. || q.x > 1. || q.y < 0. || q.y > 1. || q.z > 1.) return 1.;
  float s = spread / ${SIZE}.;
  float z = q.z - .0008;
  float lit = 0.;
  ${PCF_TAPS}
  vec2 e = smoothstep(0., .08, q.xy) * (1. - smoothstep(.92, 1., q.xy));
  return mix(1., lit / 12., e.x * e.y);
}
float beamLit(vec3 p){ return pcf(beamShadow, beamMatrix, p, 5.); }
float keyLit(vec3 p){ return pcf(keyShadow, keyMatrix, p, 7.); }
`

interface Caster {
  camera: PerspectiveCamera
  target: WebGLRenderTarget
  matrix: Matrix4
}

function caster(fov: number, matrix: Matrix4): Caster {
  const depth = new DepthTexture(SIZE, SIZE, UnsignedIntType)
  depth.minFilter = depth.magFilter = NearestFilter
  const target = new WebGLRenderTarget(SIZE, SIZE, { depthTexture: depth, format: RedFormat })
  const camera = new PerspectiveCamera(fov, 1, 0.6, 18)
  camera.layers.set(CASTER_LAYER)
  return { camera, target, matrix }
}

interface Shadows {
  aim: Vector3
  active: boolean
  draw(renderer: WebGLRenderer, scene: Scene, holder: Light, others: readonly Light[]): void
  dispose(): void
}

export function createShadows(light: Light): Shadows {
  const beam = caster(70, new Matrix4())
  const key = caster(100, new Matrix4())
  const raised = new Matrix4()
  const from = new Vector3()
  const to = new Vector3()
  light.beamShadow.value = beam.target.depthTexture
  light.keyShadow.value = key.target.depthTexture
  const depthOnly = new MeshDepthMaterial({ side: DoubleSide, colorWrite: false })
  const ahead = new Vector3(0, 0.6, -6)
  let beamCleared = false
  let keyCleared = false
  const render = (renderer: WebGLRenderer, scene: Scene, c: Caster, from: Vector3, to: Vector3): void => {
    c.camera.position.copy(from)
    c.camera.lookAt(to)
    c.camera.updateMatrixWorld()
    c.matrix.multiplyMatrices(c.camera.projectionMatrix, c.camera.matrixWorldInverse)
    renderer.setRenderTarget(c.target)
    renderer.render(scene, c.camera)
  }
  const shadows: Shadows = {
    aim: new Vector3(0, 0, -4),
    active: false,
    draw(renderer, scene, holder, others) {
      const drawBeam = holder.beam.value > 0 && (shadows.active || !beamCleared)
      const drawKey = holder.key.value > 0 && (shadows.active || !keyCleared)
      if (drawBeam || drawKey) {
        const background = scene.background
        scene.background = null
        scene.overrideMaterial = depthOnly
        const rise = holder.rise.value
        if (drawBeam) {
          beamCleared = !shadows.active
          render(renderer, scene, beam, light.beamAt.value, ahead)
        }
        if (drawKey) {
          keyCleared = !shadows.active
          from.copy(holder.keyAt.value).setY(holder.keyAt.value.y + rise)
          to.copy(shadows.aim).setY(shadows.aim.y + rise)
          render(renderer, scene, key, from, to)
        }
        scene.overrideMaterial = null
        scene.background = background
      }
      for (const each of others) {
        raised.makeTranslation(0, each.rise.value, 0)
        each.beamMatrix.value.multiplyMatrices(beam.matrix, raised)
        each.keyMatrix.value.multiplyMatrices(key.matrix, raised)
      }
    },
    dispose() {
      beam.target.depthTexture?.dispose()
      beam.target.dispose()
      key.target.depthTexture?.dispose()
      key.target.dispose()
      depthOnly.dispose()
    },
  }
  return shadows
}
