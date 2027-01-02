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

export function unpack(text: string): Float32Array {
  const bytes = Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))
  return Float32Array.from(new Int16Array(bytes.buffer), (value) => value / 32767)
}

const decoded = new Map<MoveName, Move>()
const rotations = new Map<MoveName, QuaternionKeyframeTrack[]>()

export function readMove(name: MoveName): Move {
  const cached = decoded.get(name)
  if (cached) return cached
  const { frames, turns, shifts } = takes[name]
  const move: Move = {
    times: Array.from({ length: frames }, (_, i) => i / MOVE_RATE),
    turns: unpack(turns),
    shifts: unpack(shifts),
  }
  decoded.set(name, move)
  return move
}

function rotationTracks(name: MoveName): QuaternionKeyframeTrack[] {
  const cached = rotations.get(name)
  if (cached) return cached
  const { times, turns } = readMove(name)
  const count = times.length
  const tracks = BONES.map((bone, k) => {
    const values = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) {
      const src = (i * BONES.length + k) * 4
      const dst = i * 4
      values[dst] = turns[src]
      values[dst + 1] = turns[src + 1]
      values[dst + 2] = turns[src + 2]
      values[dst + 3] = turns[src + 3]
    }
    return new QuaternionKeyframeTrack(`${bone}.quaternion`, times, values)
  })
  rotations.set(name, tracks)
  return tracks
}

export function moveClips(scene: Object3D): AnimationClip[] {
  const hips = scene.getObjectByName('Hips')
  if (!hips) return []
  const { x, y, z } = hips.position
  return MOVES.map((name) => {
    const { times, shifts } = readMove(name)
    const tracks = rotationTracks(name)
    const count = times.length
    const path = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      const at = i * 3
      path[at] = x + shifts[at] * y
      path[at + 1] = y + shifts[at + 1] * y
      path[at + 2] = z + shifts[at + 2] * y
    }
    return new AnimationClip(name, -1, [...tracks, new VectorKeyframeTrack('Hips.position', times, path)])
  })
}
