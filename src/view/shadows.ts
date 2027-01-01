import {
  DepthTexture,
  DoubleSide,
  MeshDepthMaterial,
  NearestFilter,
  PerspectiveCamera,
  UnsignedIntType,
  Vector3,
  WebGLRenderTarget,
  type Matrix4,
  type Scene,
  type WebGLRenderer,
} from 'three'
import type { Light } from './light.ts'

export const CASTER_LAYER = 3
const SIZE = 1024

export const SHADOWS = `
uniform sampler2D beamShadow, keyShadow;
uniform mat4 beamMatrix, keyMatrix;
float pcf(sampler2D map, mat4 m, vec3 p, float spread){
  vec4 c = m * vec4(p, 1.);
  if (c.w <= 0.) return 1.;
  vec3 q = c.xyz / c.w * .5 + .5;
  if (q.x < 0. || q.x > 1. || q.y < 0. || q.y > 1. || q.z > 1.) return 1.;
  float lit = 0.;
  for (int i = 0; i < 12; i++) {
    float f = float(i) + .5;
    vec2 o = vec2(cos(f * 2.39996), sin(f * 2.39996)) * sqrt(f / 12.) * spread / ${SIZE}.;
    lit += step(q.z - .0008, texture2D(map, q.xy + o).r);
  }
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
  const target = new WebGLRenderTarget(SIZE, SIZE, { depthTexture: depth })
  const camera = new PerspectiveCamera(fov, 1, 0.6, 18)
  camera.layers.set(CASTER_LAYER)
  return { camera, target, matrix }
}

interface Shadows {
  aim: Vector3
  active: boolean
  draw(renderer: WebGLRenderer, scene: Scene): void
}

export function createShadows(light: Light): Shadows {
  const beam = caster(70, light.beamMatrix.value)
  const key = caster(100, light.keyMatrix.value)
  light.beamShadow.value = beam.target.depthTexture
  light.keyShadow.value = key.target.depthTexture
  const depthOnly = new MeshDepthMaterial({ side: DoubleSide })
  const ahead = new Vector3(0, 0.6, -6)
  let cleared = false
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
    draw(renderer, scene) {
      if (!shadows.active && cleared) return
      cleared = !shadows.active
      const background = scene.background
      scene.background = null
      scene.overrideMaterial = depthOnly
      render(renderer, scene, beam, light.beamAt.value, ahead)
      render(renderer, scene, key, light.keyAt.value, shadows.aim)
      scene.overrideMaterial = null
      scene.background = background
    },
  }
  return shadows
}
