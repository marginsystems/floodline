import { Group, Vector3, type PerspectiveCamera } from 'three'
import { approach, clamp, hash, mix, smooth, wobble } from '../math.ts'
import { isMonster } from '../sim/route.ts'
import type { Cast, Visitor, World } from '../sim/types.ts'
import { CASTERS, type Light } from './light.ts'
import { MAIN_ONLY, MIRROR_ONLY } from './optics.ts'
import { BODIES, type ClipName } from './people.ts'
import type { Maker, Rig } from './rig.ts'
import type { Probe } from './surface.ts'

interface Actor {
  seen: Rig
  mirrored: Rig | null
  used: boolean
  fresh: boolean
  lunge: number
  gaze: number
  nod: number
  clock: number
}

interface Actors {
  group: Group
  nearest: number
  lead: Vector3 | null
  count: number
  exit: number
  place(world: World, blend: number, dt: number, camera: PerspectiveCamera, lit: number): void
  footfall(visitor: Visitor, out: Vector3): Vector3
  warm(casts: readonly Cast[], ready: () => void): void
  feet(): number[]
}

const SHOWN = new Set(['walking', 'boarding', 'barred', 'leaving'])
const angle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a))

export function createActors(make: Maker, light: Light, probe: Probe): Actors {
  const group = new Group()
  const pool = new Map<string, Rig[]>()
  const keys = new Map<Rig, string>()
  const live = new Map<number, Actor>()
  const lead = new Vector3()
  const face = new Vector3()
  const left = new Vector3()
  const right = new Vector3()
  const fill = new Vector3(0.1, 0.085, 0.07)

  const take = (cast: Cast, layer: number, casts: boolean): Rig => {
    const key = `${cast}${layer}${casts}`
    const spare = pool.get(key)?.pop()
    if (spare) {
      spare.root.visible = true
      return spare
    }
    const rig = make(cast, layer, casts)
    keys.set(rig, key)
    group.add(rig.root)
    return rig
  }
  const give = (rig: Rig | null): void => {
    if (!rig) return
    rig.root.visible = false
    const key = keys.get(rig) ?? ''
    pool.set(key, [...(pool.get(key) ?? []), rig])
  }
  const enlist = (v: Visitor): Actor => {
    const split = v.tell === 'mirror' || v.tell === 'hollow'
    const seen = take(v.cast, split ? MAIN_ONLY : 0, v.tell !== 'hollow')
    const mirrored = v.tell === 'mirror' ? take('stalker', MIRROR_ONLY, false) : null
    const actor = { seen, mirrored, used: true, fresh: true, lunge: 0, gaze: 0, nod: 0, clock: v.id * 1.7 }
    live.set(v.id, actor)
    return actor
  }

  const clipFor = (v: Visitor): ClipName => {
    if (v.state === 'barred' && v.halted) return 'knock'
    if (v.tell === 'hollow' && v.shown > 0) return 'idle'
    return v.gait
  }

  const drive = (rig: Rig, clip: ClipName, actor: Actor, dt: number): void => {
    if (actor.fresh) rig.blend.snap(clip)
    else rig.blend.toward(clip, clip === 'lunge' ? 18 : clip === 'knock' ? 9 : 10, dt)
  }

  const dress = (rig: Rig, v: Visitor, x: number, z: number, t: number, lit: number, mirror: boolean): void => {
    const { warp, skin } = rig
    const shown = v.shown
    const side = v.id % 2 ? 1 : -1
    const snap = smooth(0, 0.4, shown)
    const burst = shown > 0 && shown < 1 ? 1 - shown : 0
    const early = smooth(0.3, 1.5, v.age)
    const leaving = v.state === 'leaving'
    let dark = leaving ? 0 : 1 - lit * Math.max(smooth(1.1, 2, v.age), smooth(-5.5, -4.5, z))
    let turn = 0
    let glow = 0
    let lift = 0
    Object.assign(warp, {
      swell: 0,
      tilt: 0,
      stretch: 0,
      reach: 0,
      twitch: 0,
      lookYaw: 0,
      lookPitch: 0,
      scream: 0,
      eyes: 0,
    })
    warp.fear = leaving ? 0 : v.running ? 1 : v.state === 'boarding' ? 0.2 : v.state === 'barred' ? 1 : 0.5
    const lid = (t + v.id * 1.3) % 3.7
    warp.blink = lid < 0.16 ? Math.sin((lid / 0.16) * Math.PI) : 0
    const jerk = hash(t * 5, v.id) > 0.65 ? wobble(t * 14, v.id + 9) * 0.3 : 0

    switch (mirror ? 'stalker' : v.tell) {
      case 'twist':
        turn = shown
        warp.scream = 1.2 * snap
        warp.twitch = jerk * 0.6 * shown + burst * wobble(t * 30, 1) * 0.4
        warp.reach = 0.4 * snap
        warp.stretch = 0.12 * snap
        warp.swell = 0.15 * snap
        warp.tilt = side * 0.25 * snap
        warp.eyes = 0.4 * snap
        glow = 0.08 * shown
        break
      case 'neck':
        warp.tilt = side * (0.4 * early + 0.7 * snap + 0.15 * jerk * shown)
        warp.stretch = 0.12 * snap
        turn = shown
        warp.scream = 0.8 * snap
        break
      case 'stretch':
        warp.stretch = 0.08 * early + 0.3 * smooth(0, 1, shown)
        warp.reach = 0.15 * early + 0.55 * smooth(0, 1, shown)
        turn = shown
        warp.scream = 0.9 * snap
        break
      case 'eyes': {
        const flash = shown > 0 && hash(t * 6, v.id) > 0.6
        warp.eyes = Math.max(0.9 * early, 1.3 * shown)
        turn = flash ? 1 : 0.6 * shown
        warp.scream = flash ? 1.1 : 0.3 * shown
        warp.twitch = flash ? jerk : 0
        dark = Math.max(dark, (flash ? 0.2 : 0.75) * shown)
        glow = 0.06 * shown
        break
      }
      case 'hollow':
        lift = (0.1 + 0.03 * Math.sin(t * 2.5)) * smooth(0, 1, shown)
        break
      case 'stalker':
        dark = mirror ? 0 : Math.max(dark * 0.6, 0.15)
        warp.eyes = 1
        warp.scream = 0.8
        warp.twitch = jerk * 0.6
        glow = mirror ? 1.2 : 0
        break
      default:
        if (v.state === 'walking' && !v.running) warp.lookYaw = wobble(t * 0.6, v.id) * 0.2
        if (v.state === 'walking' && v.running && v.cast === 'guard')
          warp.lookYaw = side * 1.1 * smooth(0.3, 0.8, Math.sin(v.age * 2.2))
        if (leaving) warp.lookYaw = wobble(t * 0.5, v.id) * 0.35 * smooth(-1, -3, z)
        if (v.state === 'barred' && v.halted) warp.scream = 0.35 + 0.25 * Math.sin(t * 7)
    }
    if (v.state === 'barred' && isMonster(v)) {
      turn = 1
      warp.scream = 1
      dark = 0
    }
    rig.root.position.y = lift
    let fade = smooth(0, 0.6, v.age)
    if (leaving) fade = 1 - smooth(actors.exit - 0.4, actors.exit - 2.4, z)
    if (v.state === 'boarding') fade = 1 - smooth(1.5, 2, z)
    skin.look.set(dark * 0.93, glow, turn, 0)
    skin.extra.set(mirror ? 2.2 : leaving ? 1.6 : 0.95, mirror ? 1.5 : leaving ? 0.3 : 1.3, 1, fade)
    if (leaving) skin.rim.setRGB(0.25, 0.18, 0.11)
    else skin.rim.setRGB(0.12, 0.17, 0.26).multiplyScalar(0.8 + dark * 1.6)
    if (v.tell === 'stalker') {
      skin.rim.setRGB(0.1, 0.12, 0.18)
      skin.extra.z = 0.6
      warp.eyes = 0.6
    }
    if (mirror) skin.rim.setRGB(1.2, 0.15, 0.1)
    if (v.tell === 'stalker') skin.glow.setRGB(0.75, 0.9, 1)
    else skin.glow.setRGB(1, 0.12, 0.05)
    probe([x, 0.5, z], skin.low)
    probe([x, 1.5, z], skin.high)
    if (leaving)
      for (const cube of [skin.low, skin.high]) cube.forEach((c, i) => c.addScaledVector(fill, i === 4 ? 1.6 : 0.6))
  }

  const actors: Actors = {
    group,
    nearest: 8,
    lead: null,
    count: 0,
    exit: -11,
    feet() {
      const first = live.values().next().value
      if (!first) return []
      return [...first.seen.footAt(true, left).toArray(), ...first.seen.footAt(false, right).toArray()]
    },
    warm(casts, ready) {
      const rigs = casts.map((cast) => take(cast, 0, true))
      for (const rig of rigs) rig.pose(0, 0, 0)
      ready()
      for (const rig of rigs) give(rig)
    },
    footfall(v, out) {
      const actor = live.get(v.id)
      if (!actor) return out.set(v.x, 0, v.z)
      actor.seen.footAt(true, left)
      actor.seen.footAt(false, right)
      const steps = BODIES[v.cast].clips[v.gait].steps
      const phase = v.stride % 1
      let index = 0
      let best = 2
      steps.forEach((at, i) => {
        const gap = (phase - at + 1) % 1
        if (gap < best) {
          best = gap
          index = i
        }
      })
      return out.copy(index % 2 ? right : left).setY(0)
    },
    place(world, blend, dt, camera, lit) {
      const t = light.time.value
      actors.nearest = 8
      actors.lead = null
      actors.count = 0
      for (const c of light.casters.value) c.w = 0
      for (const actor of live.values()) actor.used = false

      for (const v of world.visitors) {
        const killer = world.killer === v
        if (world.killer ? !killer : !SHOWN.has(v.state)) continue
        const actor = live.get(v.id) ?? enlist(v)
        actor.used = true
        const x = mix(v.lastX, v.x, blend)
        const z = mix(v.lastZ, v.z, blend)
        const yaw = mix(v.lastYaw, v.yaw, blend)
        const stride = mix(v.lastStride, v.stride, blend)
        const rig = actor.seen

        if (killer) {
          actor.lunge += dt
          const k = smooth(0, 0.3, world.clock)
          drive(rig, 'lunge', actor, dt)
          dress(rig, v, x, z, t, 1, false)
          Object.assign(rig.warp, {
            tilt: 0.15 * wobble(t * 12, 3),
            stretch: 0.1,
            reach: 0.2,
            swell: 0.1,
            scream: 1.2,
            eyes: 0.25,
          })
          rig.warp.twitch = wobble(t * 25, 5) * 0.15
          rig.skin.look.set(0, 0.2, 1, 0)
          rig.skin.extra.set(1.4, 1, 1, 1)
          rig.root.position.set(x, 0, z)
          rig.root.rotation.set(0, 0, 0)
          rig.pose(stride, t, actor.lunge + 0.25)
          rig.headAt(face)
          const shake = 0.015
          rig.root.position.x += (camera.position.x - face.x) * k + wobble(t * 25, 1) * shake
          rig.root.position.y += (camera.position.y - 0.08 - face.y) * k + wobble(t * 25, 2) * shake
          rig.root.position.z += (camera.position.z - 0.62 - face.z) * k
          for (const c of rig.skin.high) c.set(0.25, 0.22, 0.22)
          rig.skin.high[4].set(0.9, 0.75, 0.7)
          rig.skin.high[3].set(0.8, 0.3, 0.25)
          if (actor.mirrored) actor.mirrored.root.visible = false
          actors.nearest = 0.8
          actors.count = 1
          actor.fresh = false
          continue
        }

        const clip = clipFor(v)
        actor.clock = v.halted ? v.since : actor.clock + dt
        const watching = !isMonster(v) && (v.state === 'boarding' || (v.state === 'walking' && !v.running && z > -3.5))
        for (const r of [rig, actor.mirrored]) {
          if (!r) continue
          const mirror = r === actor.mirrored
          drive(r, mirror && clip === 'walk' ? 'creep' : clip, actor, dt)
          r.root.position.set(x, 0, z)
          r.root.rotation.set(0, yaw, 0)
          dress(r, v, x, z, t, lit, mirror)
          if (!mirror) {
            const toEye = clamp(angle(Math.atan2(camera.position.x - x, camera.position.z - z) - yaw), -0.9, 0.9)
            const gaze = watching ? toEye * 0.7 : r.warp.lookYaw
            actor.gaze = actor.fresh ? gaze : approach(actor.gaze, gaze, 5, dt)
            actor.nod = approach(actor.nod, watching ? 0.08 : 0, 5, dt)
            r.warp.lookYaw = actor.gaze
            r.warp.lookPitch = actor.nod
          }
          r.pose(stride, actor.clock, 0)
        }
        actor.fresh = false
        if (actors.count < CASTERS && v.tell !== 'hollow')
          light.casters.value[actors.count].set(x, z, 0.36, 0.55 * rig.skin.extra.w)
        actors.count++
        const gap = camera.position.z - z
        if ((v.state === 'walking' || v.state === 'barred') && (!actors.lead || gap < actors.nearest)) {
          actors.nearest = gap
          actors.lead = lead.set(x, 0, z)
        }
      }
      for (const [id, actor] of live)
        if (!actor.used) {
          give(actor.seen)
          give(actor.mirrored)
          live.delete(id)
        }
    },
  }
  return actors
}
