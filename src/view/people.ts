import manifest from '../generated/people.json' with { type: 'json' }
import { PEOPLE } from '../sim/route.ts'
import type { Cast, Gait, Gaits, Stride } from '../sim/types.ts'
import type { Vec3 } from './field.ts'
import { MOVES } from './moves.ts'
import { STRIDES, walkOf } from './walks.ts'

export const CLIPS = ['walk', 'run', 'creep', 'idle', 'knock', 'lunge', ...MOVES] as const
export type ClipName = (typeof CLIPS)[number]

interface GaitClip {
  duration: number
  speed: number
  steps: number[]
}

type Clips = Record<Gait, GaitClip> & {
  idle: { duration: number }
  knock: { duration: number; hits: number[] }
  lunge: { duration: number }
}

interface Body {
  height: number
  eyes: Vec3[]
  prop: string | null
  clips: Clips
}

export const CAST: readonly Cast[] = [...PEOPLE, 'stalker']

const vec = (v: number[]): Vec3 => [v[0], v[1], v[2]]

function read(cast: Cast): Body {
  const entry: Omit<Body, 'eyes'> & { eyes: number[][] } = manifest[cast]
  const clips = { ...entry.clips }
  for (const name of STRIDES) {
    const walk = walkOf(cast, name)
    if (walk) clips[name] = { duration: walk.duration, speed: walk.speed, steps: walk.steps }
  }
  return { height: entry.height, prop: entry.prop, clips, eyes: entry.eyes.map(vec) }
}

export const BODIES: Readonly<Record<Cast, Body>> = {
  nurse: read('nurse'),
  clerk: read('clerk'),
  elder: read('elder'),
  guard: read('guard'),
  hoodie: read('hoodie'),
  courier: read('courier'),
  lady: read('lady'),
  worker: read('worker'),
  stalker: read('stalker'),
}

const stride = (clip: GaitClip): Stride => ({
  speed: clip.speed,
  cycle: clip.speed * clip.duration,
  steps: clip.steps.length ? clip.steps : [0, 0.5],
})
const gaitsOf = (cast: Cast): Record<Gait, Stride> => {
  const { walk, run, creep } = BODIES[cast].clips
  return { walk: stride(walk), run: stride(run), creep: stride(creep) }
}

export const GAITS: Gaits = {
  nurse: gaitsOf('nurse'),
  clerk: gaitsOf('clerk'),
  elder: gaitsOf('elder'),
  guard: gaitsOf('guard'),
  hoodie: gaitsOf('hoodie'),
  courier: gaitsOf('courier'),
  lady: gaitsOf('lady'),
  worker: gaitsOf('worker'),
  stalker: gaitsOf('stalker'),
}
