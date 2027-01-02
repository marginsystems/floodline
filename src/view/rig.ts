import {
  AdditiveBlending,
  AnimationMixer,
  CanvasTexture,
  Euler,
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
import { mix, smooth } from '../math.ts'
import { createFangs } from './fangs.ts'
import { GLOW_FRONT, MASKS } from './mask.ts'
import { createParcel } from './parcel.ts'
import { createPin } from './pin.ts'
import type { Grip } from './pry.ts'
import { palmTo, type Arm } from './reach.ts'
import { CASTER_LAYER } from './shadows.ts'
import { createBlend, type Blend } from './blend.ts'
import { createSkin, type Look } from './skin.ts'
import { CURLS, pocket } from './wrap.ts'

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
  grip(left: boolean, grip: Grip, weight: number): void
  stare(roll: number, pitch: number, weight: number): void
  carry(on: boolean): void
  setLayers(layer: number, casts: boolean): void
}

export type Maker = (cast: Cast, layer: number, casts: boolean) => Rig

const BONES = [
  'Hips',
  'Spine',
  'Spine1',
  'Spine2',
  'Neck',
  'Head',
  'Jaw',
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
  name: string
  knuckle: number
  node: Object3D
  turn: Quaternion
  rest: Quaternion
}

const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'] as const
const MOVING: ReadonlySet<ClipName> = new Set(['walk', 'run', 'creep'])
const ONCE: ReadonlySet<ClipName> = new Set(['lunge', 'pry', 'grab'])
const LOADED: readonly ClipName[] = ['walk', 'run', 'creep', 'idle']
const TUCKED: readonly ClipName[] = ['walk', 'creep', 'idle']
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
const euler = new Euler()
const axis = new Vector3()
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)
const SPINE_STRETCH: readonly BoneName[] = ['Spine1', 'Spine2', 'Neck']
const ARM_STRETCH: readonly BoneName[] = ['LeftForeArm', 'LeftHand', 'RightForeArm', 'RightHand']
const LEG_STRETCH: readonly BoneName[] = ['LeftLeg', 'LeftFoot', 'RightLeg', 'RightFoot']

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

function knuckleLine(scene: Object3D, left: boolean): Vector3 {
  const side = left ? 'Left' : 'Right'
  const index = scene.getObjectByName(`${side}HandIndex1`)
  const pinky = scene.getObjectByName(`${side}HandPinky1`)
  if (!index || !pinky) return new Vector3(0, 0, 1)
  const line = new Vector3().subVectors(index.position, pinky.position).normalize()
  return left ? line.negate() : line
}

export function createRig(cast: Cast, model: Model, light: Light, layer: number, casts: boolean): Rig {
  const body = BODIES[cast]
  const scene = clone(model.scene)
  const root = new Group()
  root.add(scene)
  const mask = MASKS[cast]
  const [leftEye, rightEye] = mask.eyes
  const skin = createSkin(light, body.height, [Math.min(1, leftEye), Math.min(1, rightEye)])
  const faces: Pick<Mesh, 'morphTargetDictionary' | 'morphTargetInfluences'>[] = []
  const layered: { node: Object3D; shadow: boolean }[] = []
  scene.traverse((node) => {
    if (!(node instanceof Mesh)) return
    const source: unknown = node.material
    if (!(source instanceof MeshStandardMaterial)) return
    node.material = skin.material(source, model.dread)
    node.frustumCulled = false
    const shadow = !(node instanceof SkinnedMesh && (source.alphaTest > 0 || source.transparent))
    node.layers.set(layer)
    if (casts && shadow) node.layers.enable(CASTER_LAYER)
    layered.push({ node, shadow })
    if (node.morphTargetDictionary) faces.push(node)
  })

  const skull = scene.getObjectByName(`${cast}_head`)
  let fangs: SkinnedMesh | null = null
  if (skull instanceof SkinnedMesh && mask.bite && model.dread) {
    const enamel = new MeshStandardMaterial({ name: `${cast}_head`, map: model.dread })
    fangs = createFangs(skull, mask.bite, skin.material(enamel, model.dread))
    fangs.layers.set(layer)
    faces.push(fangs)
    scene.add(fangs)
  }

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
        return node
          ? [{ name, knuckle: knuckle - 1, node, turn: node.quaternion.clone(), rest: node.quaternion.clone() }]
          : []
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
  const allFingers = [...hands.left, ...hands.right]
  const knuckles = { left: knuckleLine(scene, true), right: knuckleLine(scene, false) }
  const arms = { left: armOf(true), right: armOf(false) }
  const prop = scene.getObjectByName(`${cast}_prop`)
  const parcel = cast === 'courier' && prop ? createParcel(scene, prop) : null

  const mixer = new AnimationMixer(scene)
  const actions = new Map<ClipName, AnimationAction>()
  for (const name of CLIPS) {
    const clip = model.clips.find((c) => c.name === name) ?? model.clips[0]
    if (!clip) continue
    const own = [...actions.values()].some((a) => a.getClip() === clip) ? clip.clone() : clip
    const action = mixer.clipAction(own)
    action.setLoop(ONCE.has(name) ? LoopOnce : LoopRepeat, Infinity)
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
  const ahead = new Vector3(0, 0, 1 / headScale).applyQuaternion(head.getWorldQuaternion(new Quaternion()).invert())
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
  const eyes = dots(glowMat, 0.075, GLOW_FRONT)
  const embers = dots(emberMat, 0.08, 0.0525)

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
  const shown = (names: readonly ClipName[]): number =>
    names.reduce((sum, name) => sum + (blend.weights.get(name) ?? 0), 0)
  const warm = (): void => {
    const belly = joints.get('Spine1')?.node
    const tucked = shown(TUCKED)
    if (!belly || tucked <= 0) return
    const at = root.worldToLocal(belly.getWorldPosition(new Vector3()))
    const turn = root.getWorldQuaternion(new Quaternion())
    for (const left of [true, false]) {
      const arm = left ? arms.left : arms.right
      if (!arm) continue
      const { place, fingers, facing, elbow } = pocket(left, at)
      for (const way of [fingers, facing, elbow]) way.applyQuaternion(turn)
      palmTo(arm, root.localToWorld(place), tucked, fingers, facing, elbow)
    }
  }
  const hold = (): void => {
    if (cast === 'hoodie') warm()
    if (!parcel || !prop?.visible) return
    const front = shown(LOADED)
    parcel.place(front)
    if (front <= 0) return
    for (const left of [true, false]) {
      const arm = left ? arms.left : arms.right
      if (!arm) continue
      for (const { name, knuckle, node, rest } of left ? hands.left : hands.right) {
        node.quaternion.slerp(rest, front)
        node.rotateOnAxis(left ? knuckles.left : knuckles.right, (CURLS[name]?.[knuckle] ?? 0) * front)
      }
      const { place, fingers, facing, elbow } = parcel.palm(left)
      palmTo(arm, place, front, fingers, facing, elbow)
    }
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
    grip(left, { place, fingers, facing, curl }, weight) {
      const arm = left ? arms.left : arms.right
      if (!arm || weight <= 0) return
      for (const { node, rest } of left ? hands.left : hands.right) {
        node.quaternion.slerp(rest, weight)
        node.rotateOnAxis(left ? knuckles.left : knuckles.right, curl * weight)
      }
      palmTo(arm, place, weight, fingers, facing)
    },
    stare(roll, pitch, weight) {
      const up = head.parent
      if (!up || weight <= 0) return
      root.getWorldQuaternion(qa)
      qb.setFromEuler(euler.set(pitch, 0, roll))
      qa.multiply(qb)
      up.getWorldQuaternion(qc).invert().multiply(qa)
      head.quaternion.slerp(qc, weight)
      head.updateMatrixWorld(true)
    },
    carry(on) {
      if (prop) prop.visible = on
    },
    setLayers(nextLayer, nextCasts) {
      for (const item of layered) {
        item.node.layers.set(nextLayer)
        if (nextCasts && item.shadow) item.node.layers.enable(CASTER_LAYER)
      }
      if (fangs) fangs.layers.set(nextLayer)
      for (const eye of eyes) eye.layers.set(nextLayer)
      for (const dot of embers) dot.layers.set(nextLayer)
      pin?.setLayer(nextLayer)
    },
    pose(phase, clock, once) {
      for (const [name, action] of actions) {
        const w = blend.weights.get(name) ?? 0
        const length = action.getClip().duration
        action.enabled = w > 0
        action.setEffectiveWeight(w)
        if (w <= 0) continue
        if (MOVING.has(name)) action.time = (((phase % 1) + 1) % 1) * length
        else if (ONCE.has(name)) action.time = Math.min(length - 1e-3, Math.max(0, once))
        else action.time = ((clock % length) + length) % length
      }
      for (const joint of joints.values()) {
        joint.node.quaternion.copy(joint.turn)
        joint.node.position.copy(joint.place)
      }
      for (const finger of allFingers) finger.node.quaternion.copy(finger.turn)
      mixer.update(0)
      for (const finger of allFingers) finger.turn.copy(finger.node.quaternion)
      for (const joint of joints.values()) {
        joint.turn.copy(joint.node.quaternion)
        joint.place.copy(joint.node.position)
      }

      if (warp.stretch > 0 || warp.reach > 0) {
        const s = 1 + warp.stretch
        for (const name of SPINE_STRETCH) lengthen(name, s)
        lengthen('Head', 1 + warp.stretch * 2.2)
        for (const name of ARM_STRETCH) lengthen(name, 1 + warp.reach)
        for (const name of LEG_STRETCH) lengthen(name, 1 + warp.stretch * 0.5)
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
      const bared = cast === 'stalker' ? 1 : skin.look.z
      const [wide, tall, deep] = mask.head
      joints
        .get('Head')
        ?.node.scale.set(1 + (wide - 1) * bared, 1 + (tall - 1) * bared, 1 + (deep - 1) * bared)
        .multiplyScalar(1 + warp.swell)
      if (fangs) fangs.visible = bared > 0.05
      const open = bared * Math.min(1, warp.scream)
      if (open > 0) {
        rotate('Jaw', X, mask.gape * open)
        rotate('Jaw', Z, mask.skew * open)
        const jaw = joints.get('Jaw')
        if (jaw) jaw.node.position.y -= mask.drop * open
      }
      if (warp.twitch) {
        rotate('Spine2', Z, warp.twitch * 0.5)
        rotate('Head', Y, warp.twitch)
        rotate('LeftArm', X, warp.twitch * 1.5)
        rotate('RightForeArm', X, -warp.twitch * 2)
      }
      hold()
      face('fear', warp.fear)
      face('scream', warp.scream)
      face('blink', warp.blink)
      if (mask.glow) glowMat.color.setRGB(...mask.glow)
      else glowMat.color.copy(skin.glow)
      glowMat.color.multiplyScalar(warp.eyes * 3.5 * mix(0.2, 1, smooth(0.4, 0.9, warp.spark)))
      eyes.forEach((eye, i) => {
        const size = mask.eyes[i] ?? 0
        eye.visible = warp.eyes * size > 0.01
        eye.scale.setScalar((0.075 * warp.spark * size) / headScale)
      })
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
