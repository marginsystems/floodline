import { Bone, Matrix4, Quaternion, Skeleton, SkinnedMesh, Vector3, type Object3D } from 'three'
import { wrap, type Hold } from './wrap.ts'

const SIZE = new Vector3(0.36, 0.25, 0.27)
const HELD = new Vector3(0, 1.11, 0.285)
const FOLLOW = 0.55
const PITCH = -0.05

interface Parcel {
  place(front: number): void
  palm(left: boolean): Hold
}

function squared(normals: readonly Vector3[], forward: Vector3, side: Vector3): Quaternion {
  let z = forward.clone().normalize()
  let x = side.clone().normalize()
  for (const near of [0.9, 0.96, 0.98, 0.985, 0.985]) {
    const mean = (axis: Vector3): Vector3 => {
      const sum = new Vector3()
      for (const n of normals) {
        const along = n.dot(axis)
        if (Math.abs(along) > near) sum.addScaledVector(n, Math.sign(along))
      }
      return sum.lengthSq() ? sum.normalize() : axis
    }
    z = mean(z)
    x = mean(x)
    x.addScaledVector(z, -x.dot(z)).normalize()
  }
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, z.clone().cross(x), z))
}

const skinned = (node: Object3D): node is SkinnedMesh => node instanceof SkinnedMesh

export function createParcel(scene: Object3D, prop: Object3D): Parcel | null {
  if (!skinned(prop)) return null
  const hand = scene.getObjectByName('RightHand')
  const middle = scene.getObjectByName('RightHandMiddle1')
  const index = scene.getObjectByName('RightHandIndex1')
  const pinky = scene.getObjectByName('RightHandPinky1')
  const spine = scene.getObjectByName('Spine1')
  const slot = prop.skeleton.bones.findIndex((bone) => bone === hand)
  if (!hand || !middle || !index || !pinky || !spine || slot < 0) return null
  const fingers = middle.position.clone().normalize()
  const palm = index.position.clone().cross(pinky.position).normalize()
  const points = prop.geometry.getAttribute('position')
  const facing = prop.geometry.getAttribute('normal')
  const normals = Array.from({ length: facing.count }, (_, i) => new Vector3().fromBufferAttribute(facing, i))
  const turn = squared(normals, fingers, palm)
  const back = turn.clone().invert()
  const low = new Vector3(Infinity, Infinity, Infinity)
  const high = low.clone().negate()
  for (let i = 0; i < points.count; i++) {
    const p = new Vector3().fromBufferAttribute(points, i).applyQuaternion(back)
    low.min(p)
    high.max(p)
  }
  const centre = low.add(high).multiplyScalar(0.5).applyQuaternion(turn)
  const packed = new Matrix4().compose(centre, turn, new Vector3(1, 1, 1))
  const inHand = prop.skeleton.boneInverses[slot].clone().multiply(packed)
  const box = new Bone()
  scene.add(box)
  const bones = prop.skeleton.bones.map((bone, i) => (i === slot ? box : bone))
  const inverses = prop.skeleton.boneInverses.map((m, i) => (i === slot ? packed.clone().invert() : m.clone()))
  prop.skeleton = new Skeleton(bones, inverses)

  scene.updateMatrixWorld(true)
  const inScene = (node: Object3D): Matrix4 => scene.matrixWorld.clone().invert().multiply(node.matrixWorld)
  const settled = new Vector3().setFromMatrixPosition(inScene(spine))
  const at = new Vector3()
  const way = new Quaternion()
  const size = new Vector3()
  return {
    place(front) {
      const carried = inScene(hand).multiply(inHand)
      carried.decompose(box.position, box.quaternion, size)
      if (front > 0) {
        const now = inScene(spine)
        now.decompose(at, way, size)
        const tilt = new Quaternion().slerp(way, 0.3)
        tilt.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), PITCH))
        at.sub(settled).multiplyScalar(FOLLOW).add(HELD)
        box.position.lerp(at, front)
        box.quaternion.slerp(tilt, front)
      }
      box.updateMatrixWorld(true)
    },
    palm(left) {
      const { place, fingers, facing, elbow } = wrap(left, SIZE)
      const world = box.getWorldQuaternion(new Quaternion())
      return {
        place: box.localToWorld(place),
        fingers: fingers.applyQuaternion(world),
        facing: facing.applyQuaternion(world),
        elbow: elbow.applyQuaternion(world),
      }
    },
  }
}
