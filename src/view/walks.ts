import {
  AnimationClip,
  Quaternion,
  QuaternionKeyframeTrack,
  VectorKeyframeTrack,
  type KeyframeTrack,
  type Object3D,
} from 'three'
import takes from '../generated/walks.json' with { type: 'json' }
import type { Cast } from '../sim/types.ts'
import { BONES } from './bones.ts'
import { unpack } from './moves.ts'

export const STRIDES = ['walk', 'run'] as const
type StrideName = (typeof STRIDES)[number]

interface Walk {
  take: string
  duration: number
  speed: number
  steps: number[]
  frames: number
  turns: string
  shifts: string
}

type Arm = 'Left' | 'Right'
const KEPT: Readonly<Partial<Record<Cast, Readonly<Record<StrideName, readonly Arm[]>>>>> = {
  nurse: { walk: ['Left'], run: ['Left'] },
  clerk: { walk: ['Right'], run: [] },
  elder: { walk: ['Right'], run: [] },
  hoodie: { walk: ['Left', 'Right'], run: [] },
  lady: { walk: ['Left', 'Right'], run: ['Left'] },
}
const UPRIGHT: ReadonlySet<Cast> = new Set(['clerk', 'elder'])
const TRUNK = ['Hips', 'Spine', 'Spine1', 'Spine2'] as const
const ARM = ['Shoulder', 'Arm', 'ForeArm', 'Hand']

const all: Partial<Record<Cast, Partial<Record<StrideName, Walk>>>> = takes

export function walkOf(cast: Cast, name: StrideName): Walk | undefined {
  return all[cast]?.[name]
}

function retimed(track: KeyframeTrack, by: number): KeyframeTrack {
  const own = track.clone()
  own.scale(by)
  return own
}

type Turns = (bone: string, time: number) => Quaternion

function reader(tracks: readonly KeyframeTrack[]): Turns {
  const read = new Map(tracks.map((track) => [track.name, track] as const))
  return (bone, time) => {
    const track = read.get(`${bone}.quaternion`)
    if (!track) return new Quaternion()
    const last = track.times.length - 1
    let k = 0
    while (k < last - 1 && track.times[k + 1] < time) k++
    const share = Math.min(1, Math.max(0, (time - track.times[k]) / (track.times[k + 1] - track.times[k])))
    const from = new Quaternion().fromArray(track.values, k * 4)
    return from.slerp(new Quaternion().fromArray(track.values, (k + 1) * 4), share)
  }
}

const trunk = (turns: Turns, time: number): Quaternion =>
  TRUNK.reduce((sum, bone) => sum.multiply(turns(bone, time)), new Quaternion())

function upright(shoulder: KeyframeTrack, old: Turns, now: Turns): QuaternionKeyframeTrack {
  const values = [...shoulder.times].flatMap((time, i) =>
    trunk(now, time)
      .invert()
      .multiply(trunk(old, time))
      .multiply(new Quaternion().fromArray(shoulder.values, i * 4))
      .toArray(),
  )
  return new QuaternionKeyframeTrack(shoulder.name, [...shoulder.times], values)
}

export function walkClips(cast: Cast, scene: Object3D, clips: readonly AnimationClip[]): AnimationClip[] {
  const hips = scene.getObjectByName('Hips')
  if (!hips) return []
  const { y } = hips.position
  return STRIDES.flatMap((name) => {
    const walk = walkOf(cast, name)
    const old = clips.find((clip) => clip.name === name)
    if (!walk || !old) return []
    const held = new Set((KEPT[cast]?.[name] ?? []).flatMap((arm) => ARM.map((part) => `${arm}${part}`)))
    const times = Array.from({ length: walk.frames }, (_, i) => (i * walk.duration) / (walk.frames - 1))
    const turns = unpack(walk.turns)
    const shifts = unpack(walk.shifts)
    const own = BONES.flatMap((bone, k) => {
      if (held.has(bone)) return []
      const values = times.flatMap((_, i) => [
        ...turns.subarray((i * BONES.length + k) * 4, (i * BONES.length + k + 1) * 4),
      ])
      return [new QuaternionKeyframeTrack(`${bone}.quaternion`, times, values)]
    })
    const path = times.flatMap((_, i) => [shifts[i * 3] * y, y + shifts[i * 3 + 1] * y, shifts[i * 3 + 2] * y])
    const driven = new Set([...own.map((track) => track.name), 'Hips.position'])
    const rest = old.tracks
      .filter((track) => !driven.has(track.name))
      .map((track) => retimed(track, walk.duration / old.duration))
    if (UPRIGHT.has(cast)) {
      const before = reader(old.tracks.map((track) => retimed(track, walk.duration / old.duration)))
      const after = reader(own)
      rest.forEach((track, i) => {
        if (held.has(track.name.split('.')[0]) && track.name.includes('Shoulder'))
          rest[i] = upright(track, before, after)
      })
    }
    return [
      new AnimationClip(name, walk.duration, [...own, new VectorKeyframeTrack('Hips.position', times, path), ...rest]),
    ]
  })
}
