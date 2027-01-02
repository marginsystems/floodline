import {
  AdditiveBlending,
  AnimationMixer,
  CanvasTexture,
  Group,
  LoopOnce,
  LoopRepeat,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  SkinnedMesh,
  Sprite,
  SpriteMaterial,
  Vector3,
  type AnimationAction,
  type Object3D,
} from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import type { Cast } from '../sim/types.ts'
import type { Model } from './assets.ts'
import type { Light } from './light.ts'
import { BODIES, CLIPS, type ClipName } from './people.ts'
import { createPin } from './pin.ts'
import { palmTo, type Arm } from './reach.ts'
import { CASTER_LAYER } from './shadows.ts'
import { createBlend, type Blend } from './blend.ts'
import { createSkin, type Look } from './skin.ts'

interface Warp {
  tilt: number
  stretch: number
  reach: number
  twitch: number
  swell: number
  lookYaw: number
  lookPitch: number
  chest: number
  lean: number
  fear: number
  scream: number
  blink: number
  eyes: number
  ember: number
  pin: number
  spark: number
}

export interface Rig {
  root: Group
  skin: Look
  blend: Blend<ClipName>
  warp: Warp
  pose(phase: number, clock: number, once: number): void
  headAt(out: Vector3): Vector3
  footAt(left: boolean, out: Vector3): Vector3
  palm(left: boolean, target: Vector3, weight: number, claw: number, fingers?: Vector3): void
  carry(on: boolean): void
}

export type Maker = (cast: Cast, layer: number, casts: boolean) => Rig

const BONES = [
  'Hips',
  'Spine',
  'Spine1',
  'Spine2',
  'Neck',
  'Head',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
] as const
type BoneName = (typeof BONES)[number]

interface Joint {
  node: Object3D
  turn: Quaternion
  place: Vector3
}

interface Finger {
  node: Object3D
  turn: Quaternion
  rest: Quaternion
}

const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'] as const
const MOVING: ReadonlySet<ClipName> = new Set(['walk', 'run', 'creep'])
type Shade = [at: number, color: string]

function radial(stops: readonly Shade[]): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
    for (const [at, color] of stops) g.addColorStop(at, color)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 64, 64)
  }
  return new CanvasTexture(canvas)
}

let spark: CanvasTexture | null = null
let ember: CanvasTexture | null = null

function sparkMap(): CanvasTexture {
  spark ??= radial([
    [0, 'rgba(255,255,255,1)'],
    [0.14, 'rgba(255,255,255,.9)'],
    [0.32, 'rgba(255,255,255,.22)'],
    [1, 'rgba(255,255,255,0)'],
  ])
  return spark
}

function emberMap(): CanvasTexture {
  ember ??= radial([
    [0, 'rgba(255,255,255,1)'],
    [0.16, 'rgba(255,255,255,1)'],
    [0.3, 'rgba(150,150,150,.95)'],
    [0.5, 'rgba(15,15,15,.6)'],
    [1, 'rgba(0,0,0,0)'],
  ])
  return ember
}

const qa = new Quaternion()
const qb = new Quaternion()
const qc = new Quaternion()
const inv = new Quaternion()
const axis = new Vector3()
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)

export function stillWarp(): Warp {
  return {
    swell: 0,
    tilt: 0,
    stretch: 0,
    reach: 0,
    twitch: 0,
    lookYaw: 0,
    lookPitch: 0,
    chest: 0,
    lean: 0,
    fear: 0,
    scream: 0,
    blink: 0,
    eyes: 0,
    ember: 0,
    pin: 0,
    spark: 1,
  }
}

export function createRig(cast: Cast, model: Model, light: Light, layer: number, casts: boolean): Rig {
  const body = BODIES[cast]
  const scene = clone(model.scene)
  const root = new Group()
  root.add(scene)
  const skin = createSkin(light, body.height)
  const faces: Pick<Mesh, 'morphTargetDictionary' | 'morphTargetInfluences'>[] = []
  const dress = (node: Object3D): void => {
    node.layers.set(layer)
    if (casts) node.layers.enable(CASTER_LAYER)
  }
  scene.traverse((node) => {
    if (!(node instanceof Mesh)) return
    const source: unknown = node.material
    if (!(source instanceof MeshStandardMaterial)) return
    node.material = skin.material(source, model.dread)
    node.frustumCulled = false
    dress(node)
    if (node instanceof SkinnedMesh && (source.alphaTest > 0 || source.transparent)) node.layers.disable(CASTER_LAYER)
    if (node.morphTargetDictionary) faces.push(node)
  })

  const joints = new Map<BoneName, Joint>()
  for (const name of BONES) {
    const node = scene.getObjectByName(name)
    if (node) joints.set(name, { node, turn: node.quaternion.clone(), place: node.position.clone() })
  }
  const head = joints.get('Head')?.node ?? scene
  const leftToe = scene.getObjectByName('LeftToeBase')
  const rightToe = scene.getObjectByName('RightToeBase')

  const fingersOf = (side: 'Left' | 'Right'): Finger[] =>
    FINGERS.flatMap((name) =>
      [1, 2, 3].flatMap((knuckle) => {
        const node = scene.getObjectByName(`${side}Hand${name}${knuckle}`)
        return node ? [{ node, turn: node.quaternion.clone(), rest: node.quaternion.clone() }] : []
      }),
    )
  const armOf = (left: boolean): Arm | null => {
    const side = left ? 'Left' : 'Right'
    const [shoulder, elbow, hand, index, middle, pinky] = [
      'Arm',
      'ForeArm',
      'Hand',
      'HandIndex1',
      'HandMiddle1',
      'HandPinky1',
    ].map((name) => scene.getObjectByName(side + name))
    return shoulder && elbow && hand && index && middle && pinky
      ? { shoulder, elbow, hand, index, middle, pinky, left }
      : null
  }
  const hands = { left: fingersOf('Left'), right: fingersOf('Right') }
  const arms = { left: armOf(true), right: armOf(false) }
  const prop = scene.getObjectByName(`${cast}_prop`)

  const mixer = new AnimationMixer(scene)
  const actions = new Map<ClipName, AnimationAction>()
  for (const name of CLIPS) {
    const clip = model.clips.find((c) => c.name === name) ?? model.clips[0]
    if (!clip) continue
    const own = [...actions.values()].some((a) => a.getClip() === clip) ? clip.clone() : clip
    const action = mixer.clipAction(own)
    action.setLoop(name === 'lunge' ? LoopOnce : LoopRepeat, Infinity)
    action.clampWhenFinished = true
    action.play()
    action.paused = true
    actions.set(name, action)
  }
  const blend = createBlend(CLIPS, 'walk')

  const glowMat = new SpriteMaterial({
    map: sparkMap(),
    blending: AdditiveBlending,
    depthWrite: false,
    transparent: true,
  })
  scene.updateMatrixWorld(true)
  const headScale = head.getWorldScale(new Vector3()).x || 1
  const ahead = new Vector3(0, 0, 0.035 / headScale).applyQuaternion(head.getWorldQuaternion(new Quaternion()).invert())
  const emberMat = new SpriteMaterial({ map: emberMap(), depthWrite: false, transparent: true })
  const dots = (material: SpriteMaterial, size: number, forward: number): Sprite[] =>
    body.eyes.map((at) => {
      const s = new Sprite(material)
      s.position.set(...at).addScaledVector(ahead, forward)
      s.scale.setScalar(size / headScale)
      s.layers.set(layer)
      s.renderOrder = 6
      head.add(s)
      return s
    })
  const eyes = dots(glowMat, 0.075, 1)
  const embers = dots(emberMat, 0.08, 1.5)

  const chest = joints.get('Spine2')?.node
  const pin = chest && cast !== 'stalker' ? createPin(scene, chest, layer) : null

  const warp = stillWarp()

  const rotate = (name: BoneName, around: Vector3, angle: number): void => {
    const joint = joints.get(name)
    if (!joint || angle === 0 || !joint.node.parent) return
    root.getWorldQuaternion(qa)
    axis.copy(around).applyQuaternion(qa)
    joint.node.parent.getWorldQuaternion(qb)
    qc.setFromAxisAngle(axis, angle)
    inv.copy(qb).invert()
    joint.node.quaternion.premultiply(qb).premultiply(qc).premultiply(inv)
    joint.node.updateMatrixWorld(true)
  }
  const lengthen = (name: BoneName, by: number): void => {
    const joint = joints.get(name)
    if (joint) joint.node.position.multiplyScalar(by)
  }
  const face = (name: string, value: number): void => {
    for (const mesh of faces) {
      const i = mesh.morphTargetDictionary?.[name]
      if (i !== undefined && mesh.morphTargetInfluences) mesh.morphTargetInfluences[i] = value
    }
  }

  return {
    root,
    skin,
    blend,
    warp,
    headAt(out) {
      return head.getWorldPosition(out)
    },
    footAt(left, out) {
      const foot = (left ? leftToe : rightToe) ?? root
      return foot.getWorldPosition(out)
    },
    palm(left, target, weight, claw, fingers) {
      const arm = left ? arms.left : arms.right
      if (!arm || weight <= 0) return
      for (const { node, rest } of left ? hands.left : hands.right) {
        node.quaternion.slerp(rest, weight)
        node.rotateX(claw * weight)
      }
      palmTo(arm, target, weight, fingers)
    },
    carry(on) {
      if (prop) prop.visible = on
    },
    pose(phase, clock, once) {
      for (const [name, action] of actions) {
        const w = blend.weights.get(name) ?? 0
        const length = action.getClip().duration
        action.enabled = w > 0
        action.setEffectiveWeight(w)
        if (w <= 0) continue
        if (MOVING.has(name)) action.time = (((phase % 1) + 1) % 1) * length
        else if (name === 'lunge') action.time = Math.min(length - 1e-3, once)
        else action.time = ((clock % length) + length) % length
      }
      for (const joint of joints.values()) {
        joint.node.quaternion.copy(joint.turn)
        joint.node.position.copy(joint.place)
      }
      for (const finger of [...hands.left, ...hands.right]) finger.node.quaternion.copy(finger.turn)
      mixer.update(0)
      for (const finger of [...hands.left, ...hands.right]) finger.turn.copy(finger.node.quaternion)
      for (const joint of joints.values()) {
        joint.turn.copy(joint.node.quaternion)
        joint.place.copy(joint.node.position)
      }

      if (warp.stretch > 0 || warp.reach > 0) {
        const s = 1 + warp.stretch
        for (const name of ['Spine1', 'Spine2', 'Neck'] as const) lengthen(name, s)
        lengthen('Head', 1 + warp.stretch * 2.2)
        for (const name of ['LeftForeArm', 'LeftHand', 'RightForeArm', 'RightHand'] as const)
          lengthen(name, 1 + warp.reach)
        for (const name of ['LeftLeg', 'LeftFoot', 'RightLeg', 'RightFoot'] as const)
          lengthen(name, 1 + warp.stretch * 0.5)
        const hips = joints.get('Hips')
        if (hips) hips.node.position.y *= 1 + warp.stretch * 0.45
      }
      root.updateMatrixWorld(true)
      if (warp.lean) {
        rotate('Spine', X, warp.lean * 0.5)
        rotate('Spine1', X, warp.lean * 0.5)
        rotate('Neck', X, -warp.lean * 0.7)
      }
      if (warp.chest) {
        rotate('Spine1', Y, warp.chest * 0.45)
        rotate('Spine2', Y, warp.chest * 0.55)
      }
      if (warp.lookYaw || warp.lookPitch) {
        rotate('Neck', Y, warp.lookYaw * 0.4)
        rotate('Head', Y, warp.lookYaw * 0.6)
        rotate('Head', X, warp.lookPitch)
      }
      if (warp.tilt) {
        rotate('Neck', Z, warp.tilt * 0.45)
        rotate('Head', Z, warp.tilt * 0.55)
      }
      joints.get('Head')?.node.scale.setScalar(1 + warp.swell)
      if (warp.twitch) {
        rotate('Spine2', Z, warp.twitch * 0.5)
        rotate('Head', Y, warp.twitch)
        rotate('LeftArm', X, warp.twitch * 1.5)
        rotate('RightForeArm', X, -warp.twitch * 2)
      }
      face('fear', warp.fear)
      face('scream', warp.scream)
      face('blink', warp.blink)
      glowMat.color.copy(skin.glow).multiplyScalar(warp.eyes * 3.5)
      for (const eye of eyes) {
        eye.visible = warp.eyes > 0.01
        eye.scale.setScalar((0.075 * warp.spark) / headScale)
      }
      pin?.show(skin.extra.w > 0.5 ? warp.pin : 0)
      emberMat.color.setRGB(1.6 * warp.ember, 0.01 * warp.ember, 0)
      emberMat.opacity = Math.min(1, warp.ember * 2) * skin.extra.w
      const far = Math.min(1.25, Math.max(0.7, 0.55 - root.position.z * 0.12))
      for (const dot of embers) {
        dot.visible = warp.ember > 0.01
        dot.scale.set((0.085 * far) / headScale, (0.065 * far) / headScale, 1)
      }
    },
  }
}
