import { AnimationClip, QuaternionKeyframeTrack, VectorKeyframeTrack, type Object3D } from 'three'
import takes from '../generated/moves.json' with { type: 'json' }
import { BONES, MOVE_RATE } from './bones.ts'

export const MOVES = ['slam', 'pry', 'grab'] as const
type MoveName = (typeof MOVES)[number]

interface Move {
  times: number[]
  turns: Float32Array
  shifts: Float32Array
}

function unpack(text: string): Float32Array {
  const bytes = Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))
  return Float32Array.from(new Int16Array(bytes.buffer), (value) => value / 32767)
}

export function readMove(name: MoveName): Move {
  const { frames, turns, shifts } = takes[name]
  return {
    times: Array.from({ length: frames }, (_, i) => i / MOVE_RATE),
    turns: unpack(turns),
    shifts: unpack(shifts),
  }
}

export function moveClips(scene: Object3D): AnimationClip[] {
  const hips = scene.getObjectByName('Hips')
  if (!hips) return []
  const { x, y, z } = hips.position
  return MOVES.map((name) => {
    const { times, turns, shifts } = readMove(name)
    const tracks = BONES.map((bone, k) => {
      const values = times.flatMap((_, i) => [
        ...turns.subarray((i * BONES.length + k) * 4, (i * BONES.length + k + 1) * 4),
      ])
      return new QuaternionKeyframeTrack(`${bone}.quaternion`, times, values)
    })
    const path = times.flatMap((_, i) => [x + shifts[i * 3] * y, y + shifts[i * 3 + 1] * y, z + shifts[i * 3 + 2] * y])
    return new AnimationClip(name, -1, [...tracks, new VectorKeyframeTrack('Hips.position', times, path)])
  })
}
