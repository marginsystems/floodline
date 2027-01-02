import { Group, Vector3, type PerspectiveCamera } from 'three'
import { approach, clamp, hash, mix, smooth, wobble } from '../math.ts'
import { LANDED, prySince } from '../sim/assail.ts'
import { firstRide, sinceSnag, travelShare } from '../sim/descent.ts'
import { inWater, isMimic, isMonster } from '../sim/route.ts'
import type { Cast, Visitor, World } from '../sim/types.ts'
import { hesitating, STEP } from '../sim/world.ts'
import {
  SEEN_AT,
  blows,
  entering,
  entranceOf,
  gapToLens,
  lifted,
  palmBelow,
  palmOnGlass,
  swallowed,
  type Contact,
} from './assault.ts'
import { PANE } from './levels.ts'
import { CASTERS, type Light } from './light.ts'
import { MAIN_ONLY, MIRROR_ONLY } from './optics.ts'
import { BODIES, type ClipName } from './people.ts'
import { clutch, faceInGap, gapHalf, grasping, gripOnLeaf, leaning, lunging } from './pry.ts'
import { stillWarp, type Maker, type Rig } from './rig.ts'
import { hanging, slapping } from './snag.ts'
import type { Probe } from './surface.ts'

interface Actor {
  seen: Rig
  cover: Rig | null
  mirrored: Rig | null
  used: boolean
  fresh: boolean
  lunge: number
  gaze: number
  nod: number
  chest: number
  lean: number
  clock: number
  blows: { left: number[]; right: number[] }
  struck: boolean
  caged: boolean
}

interface Scene {
  world: World
  visitors: readonly Visitor[]
  blend: number
  dt: number
  camera: PerspectiveCamera
  lit: number
  exit: number
}

export interface Actors {
  group: Group
  nearest: number
  lead: Vector3 | null
  count: number
  contacts: Contact[]
  mouth: Vector3 | null
  place(scene: Scene): void
  footfall(visitor: Visitor, out: Vector3): Vector3
  warm(casts: readonly Cast[], ready: (roots: Group[]) => Promise<void>, hidden?: boolean): Promise<void>
  feet(): number[]
}

const angle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a))
const WATCHER_AT = new Vector3(0.2, 0, -8.2)
const CABIN_LAMP = new Vector3(0.78, 0.6, 0.43)
const FACE_AT = -0.19
const DOOR_FACE = 1.5
const LURK_SIDE = 1
const LURK_HEIGHT = { hidden: 2.5, hung: 1.44 }
const DOWN = new Vector3(0, -1, 0)
const SIDES = [true, false] as const
const ZERO_WARP = stillWarp()

const settingOff = (v: Visitor): number => smooth(0.2, 1, v.age)
const standing = (v: Visitor): boolean => v.state === 'waiting' || v.state === 'unseen'

function inView(v: Visitor, world: World): boolean {
  if (world.killer) return world.killer === v
  if (standing(v)) return v.tell !== 'stalker' && world.phase !== 'exiting' && world.phase !== 'escaped'
  return v.state !== 'aboard' && v.state !== 'gone'
}

function glance(v: Visitor): number {
  if (v.state !== 'walking' || v.cast === 'stalker' || (isMonster(v) && v.shown > 0)) return 0
  if (v.running) return smooth(-6.8, -6, v.z) * (1 - smooth(-4.2, -3.2, v.z))
  if (!hesitating(v)) return 0
  return smooth(0, 0.3, v.paused) * (1 - smooth(v.pause - 0.35, v.pause, v.paused))
}

const shoulder = (v: Visitor): number => (v.running ? (v.lane > 0 ? -1 : 1) : v.id % 2 ? 1 : -1)

export function createActors(make: Maker, light: Light, probe: Probe): Actors {
  const group = new Group()
  const pool = new Map<Cast, Rig[]>()
  const keys = new Map<Rig, Cast>()
  const live = new Map<number, Actor>()
  const lead = new Vector3()
  const face = new Vector3()
  const left = new Vector3()
  const right = new Vector3()
  const fill = new Vector3(0.1, 0.085, 0.07)
  const target = new Vector3()
  const mouth = new Vector3()
  let watcher: Rig | null = null
  let watched = 0
  let lurker: Rig | null = null
  let cast = 0
  let exit = -11

  const take = (who: Cast, layer: number, casts: boolean): Rig => {
    const spare = pool.get(who)?.pop()
    if (spare) {
      spare.setLayers(layer, casts)
      spare.root.visible = true
      return spare
    }
    const rig = make(who, layer, casts)
    keys.set(rig, who)
    group.add(rig.root)
    return rig
  }
  const give = (rig: Rig | null): void => {
    if (!rig) return
    rig.root.visible = false
    const who = keys.get(rig)
    if (!who) return
    const list = pool.get(who)
    if (list) list.push(rig)
    else pool.set(who, [rig])
  }
  const enlist = (v: Visitor): Actor => {
    const split = inWater(v.tell)
    const seen = take(v.cast, split ? MAIN_ONLY : 0, v.tell !== 'hollow')
    const cover = split && v.age < 1 ? take(v.cast, MIRROR_ONLY, false) : null
    const mirrored = v.tell === 'mirror' ? take('stalker', MIRROR_ONLY, false) : null
    const actor = {
      seen,
      cover,
      mirrored,
      used: true,
      fresh: true,
      lunge: 0,
      gaze: 0,
      nod: 0,
      chest: 0,
      lean: 0,
      clock: v.id * 1.7,
      blows: {
        left: blows(BODIES[v.cast].clips.knock, true),
        right: blows(BODIES[v.cast].clips.knock, false),
      },
      struck: false,
      caged: false,
    }
    seen.carry(true)
    live.set(v.id, actor)
    return actor
  }

  const clipFor = (v: Visitor): ClipName => {
    if (standing(v)) return 'idle'
    if (v.state === 'barred' && isMonster(v)) return !v.halted ? 'lunge' : prySince(v) >= 0 ? 'pry' : 'slam'
    if (v.state === 'barred' && v.halted) return 'knock'
    if (isMimic(v) && v.state === 'walking' && v.shown > 0) return 'lunge'
    if (v.state === 'walking' && v.pause > 0 && v.velocity < v.speed * 0.45) return 'idle'
    return v.gait
  }

  const drive = (rig: Rig, clip: ClipName, actor: Actor, dt: number): void => {
    if (actor.fresh || (clip === 'lunge' && actor.struck)) rig.blend.snap(clip)
    else rig.blend.toward(clip, clip === 'lunge' ? 18 : clip === 'knock' ? 9 : clip === 'idle' ? 12 : 10, dt)
  }

  let strength = 1
  const dress = (rig: Rig, v: Visitor, x: number, z: number, t: number, lit: number, mirror: boolean): void => {
    const { warp, skin } = rig
    const shown = v.shown
    const side = v.id % 2 ? 1 : -1
    const snap = smooth(0, 0.6, shown)
    const burst = shown > 0 && shown < 1 ? 1 - shown : 0
    const early = settingOff(v)
    const leaving = v.state === 'leaving'
    const hunter = v.tell === 'stalker'
    const caged = v.state === 'barred' && isMonster(v)
    const near = hunter ? Math.max(smooth(0.7, 1.5, v.age), smooth(-6.5, -5.5, z)) : 1
    let dark = leaving ? 0 : 1 - lit * near
    let turn = 0
    let glow = 0
    Object.assign(warp, {
      swell: 0,
      tilt: 0,
      stretch: 0,
      reach: 0,
      twitch: 0,
      lookYaw: 0,
      lookPitch: 0,
      chest: 0,
      lean: 0,
      scream: 0,
      eyes: 0,
      ember: 0,
      pin: 0,
      spark: 1,
    })
    warp.fear = leaving ? 0 : v.running ? 1 : v.state === 'boarding' ? 0.2 : v.state === 'barred' ? 1 : 0.5
    const lid = (t + v.id * 1.3) % 3.7
    warp.blink = lid < 0.16 ? Math.sin((lid / 0.16) * Math.PI) : 0
    const jerk = hash(t * 5, v.id) > 0.65 ? wobble(t * 14, v.id + 9) * 0.3 : 0

    const disguised = isMimic(v) && shown === 0
    if (!mirror && (v.tell === 'none' || disguised)) {
      if ((v.state === 'walking' && !v.running) || standing(v)) warp.lookYaw = wobble(t * 0.6, v.id) * 0.2
      if (v.state === 'walking' && v.running) {
        warp.lean = v.cast === 'elder' ? 0.08 : 0.18
        warp.scream = (0.3 + 0.12 * Math.sin(t * 9 + v.id)) * smooth(0, 0.5, v.age)
      }
      if (leaving) warp.lookYaw = wobble(t * 0.5, v.id) * 0.35 * smooth(-1, -3, z)
      if (v.state === 'barred' && v.halted) warp.scream = 0.35 + 0.25 * Math.sin(t * 7)
    }
    if (!mirror && isMimic(v) && shown > 0) {
      turn = shown
      warp.scream = 1.2 * snap
      warp.twitch = jerk * 0.6 * shown + burst * wobble(t * 30, 1) * 0.4
      warp.reach = 0.4 * snap
      warp.stretch = 0.12 * snap
      warp.swell = 0.15 * snap
      warp.tilt = side * 0.25 * snap
      warp.eyes = 0.5 * snap
      glow = 0.02 * shown
      warp.spark = 0.7
      dark = 0
    }

    switch (mirror ? 'stalker' : v.tell) {
      case 'neck':
        warp.tilt = side * (0.42 * strength * early + 0.6 * snap)
        break
      case 'pin':
        warp.pin = shown > 0 ? 0 : (1 - dark * 0.85) * early
        break
      case 'eyes':
        warp.ember = shown > 0 ? 0 : (1 + 0.15 * Math.sin(t * 3 + v.id)) * strength * early
        warp.eyes = 1.3 * shown
        warp.blink = 0
        break
      case 'stalker':
        dark = mirror ? 0 : Math.max(dark * 0.5, 0.3)
        warp.eyes = 1
        warp.scream = 0.8
        warp.twitch = jerk * 0.6
        if (!mirror && v.gait === 'run' && !v.halted) {
          warp.lean = 0.3
          warp.reach = 0.25
          warp.tilt = side * 0.2
        }
        glow = mirror ? 1.2 : 0
        break
      default:
        break
    }
    const back = mirror ? 0 : glance(v)
    if (back > 0) {
      const turnBack = shoulder(v) * back
      warp.lookYaw = mix(warp.lookYaw, shoulder(v) * 1.15, back)
      warp.chest = turnBack * (v.cast === 'elder' ? 0.3 : 0.6)
      warp.fear = Math.max(warp.fear, back)
    }
    if (caged) {
      const strain = prySince(v) >= 0 ? 1 : 0
      turn = 1
      warp.scream = 0.85 + 0.2 * strain + 0.35 * wobble(t * (4 + strain * 5), v.id)
      warp.eyes = 1.2
      warp.spark = 0.55
      warp.stretch = 0.05
      warp.reach = 0
      warp.twitch *= 0.4
      dark = 0
      glow = 0
      if (v.halted) {
        warp.lean = 0.16
        warp.tilt = 0.3 * wobble(t * 1.1, v.id + 4)
        warp.lookPitch = 0.05
      } else {
        warp.twitch = wobble(t * 30, v.id) * 0.25
        warp.tilt = (v.id % 2 ? 1 : -1) * 0.35
        warp.stretch = 0.12
        warp.reach = 0.3
        warp.scream = 1.2
      }
    }
    let fade = hunter && !caged ? smooth(0, 0.6, v.age) : mirror ? early : 1
    if (leaving) fade = 1 - smooth(exit - 0.4, exit - 2.4, z)
    if (v.state === 'boarding') fade = 1 - smooth(1.5, 2, z)
    skin.look.set(dark * 0.93, glow, turn, 0)
    skin.extra.set(mirror ? 2.2 : leaving ? 1.6 : 0.95, mirror ? 1.5 : leaving ? 0.3 : 1.3, 1, fade)
    if (leaving) skin.rim.setRGB(0.25, 0.18, 0.11)
    else skin.rim.setRGB(0.12, 0.17, 0.26).multiplyScalar(0.8 + dark * 1.6)
    if (hunter) {
      skin.rim.setRGB(0.2, 0.22, 0.3)
      skin.extra.z = 1.1
      warp.eyes = 0.9
    }
    if (mirror) skin.rim.setRGB(1.2, 0.15, 0.1)
    if (hunter) skin.glow.setRGB(0.75, 0.9, 1)
    else skin.glow.setRGB(1, 0.12, 0.05)
    probe([x, 0.5, z], skin.low)
    probe([x, 1.5, z], skin.high)
    if (v.state === 'barred' && !mirror) {
      const near = smooth(-2.6, -0.7, z) * light.cabinGain.value
      skin.high[4].addScaledVector(CABIN_LAMP, near)
      skin.high[2].addScaledVector(CABIN_LAMP, near * 0.5)
      skin.low[4].addScaledVector(CABIN_LAMP, near * 0.12)
    }
    if (leaving) {
      for (let i = 0; i < 6; i++) {
        const gain = i === 4 ? 1.6 : 0.6
        skin.low[i].addScaledVector(fill, gain)
        skin.high[i].addScaledVector(fill, gain)
      }
    }
  }

  const shade = (rig: Rig, x: number, z: number, yaw: number, fade = rig.skin.extra.w): void => {
    const slots = light.casters.value
    if (cast + 3 > CASTERS) return
    slots[cast++].set(x, z, 0.4, 0.32 * fade)
    const bx = Math.sin(yaw) * 0.07
    const bz = Math.cos(yaw) * 0.07
    const leftFoot = rig.footAt(true, left)
    const upLeft = clamp((leftFoot.y - group.position.y - 0.02) / 0.22)
    slots[cast++].set(leftFoot.x - bx, leftFoot.z - bz, 0.13 + upLeft * 0.1, 0.75 * (1 - upLeft * 0.85) * fade)
    const rightFoot = rig.footAt(false, right)
    const upRight = clamp((rightFoot.y - group.position.y - 0.02) / 0.22)
    slots[cast++].set(rightFoot.x - bx, rightFoot.z - bz, 0.13 + upRight * 0.1, 0.75 * (1 - upRight * 0.85) * fade)
  }

  const settle = (rig: Rig, x: number, y: number | null, z: number, share: number): void => {
    rig.headAt(face)
    rig.root.position.x += (x - face.x) * share
    if (y !== null) rig.root.position.y += (y - face.y) * share
    rig.root.position.z += (z - face.z) * share
    rig.root.updateMatrixWorld(true)
    rig.headAt(face)
  }

  const stooped = (share: number): number => mix(face.y, Math.min(face.y, DOOR_FACE + group.position.y), share)

  const breakIn = (rig: Rig, v: Visitor): void => {
    const half = gapHalf(light.door.value)
    const inside = lunging(v.since, half)
    settle(
      rig,
      clamp(face.x, -0.05, 0.05),
      stooped(inside),
      mix(-0.3, 0.3, inside),
      smooth(LANDED - 0.03, LANDED, v.since),
    )
    const t = light.time.value
    for (const left of SIDES) {
      const side = left ? 1 : -1
      target.set(
        side * Math.min(0.2, half - 0.06) + wobble(t * 9, side) * 0.02,
        face.y + (left ? -0.12 : 0.04),
        mix(-0.16, left ? 0.75 : 0.6, inside),
      )
      rig.palm(left, target, smooth(LANDED - 0.03, LANDED, v.since), 0.45)
    }
  }

  const pryOpen = (rig: Rig, v: Visitor, since: number): void => {
    const t = light.time.value
    const half = gapHalf(light.door.value)
    const at = faceInGap(half, t)
    const side = v.lane < 0 ? -1 : 1
    const over = leaning(since)
    const window = side * ((PANE.x0 + PANE.x1) / 2 + half)
    settle(rig, mix(window, at.x, over), stooped(over), mix(FACE_AT, at.z, over), 1)
    const out = grasping(since)
    for (const left of SIDES) {
      rig.grip(left, gripOnLeaf(left, half, face.y, t), 1)
      if (!left && out > 0) rig.grip(left, clutch(t, face.y, out), out)
    }
  }

  const assault = (rig: Rig, v: Visitor, actor: Actor): void => {
    const side = v.lane < 0 ? -1 : 1
    const rise = group.position.y
    rig.carry(false)
    rig.headAt(face)
    if (!v.halted) {
      breakIn(rig, v)
      return
    }
    const since = prySince(v)
    if (since >= 0) {
      pryOpen(rig, v, since)
      return
    }
    const sway = clamp((face.z - rig.root.position.z - 0.25) * 0.5, -0.05, 0)
    settle(rig, (side * (PANE.x0 + PANE.x1)) / 2, null, FACE_AT + sway, 1)
    for (const left of SIDES) {
      const lift = lifted(v.since, left ? actor.blows.left : actor.blows.right)
      const palm = palmOnGlass(side, left, face.y - rise, lift)
      rig.palm(left, target.set(palm.x, palm.y + rise, palm.z), 1, 0.12)
      if (lift < 0.05 && light.door.value < 0.02)
        actors.contacts.push({ key: v.id, x: palm.x, y: palm.y + rise + 0.07, left })
    }
  }

  const watch = (world: World, t: number, front: boolean): void => {
    if (!front) watched = 0
    else if (world.phase === 'title') watched = 1
    else if (firstRide(world) && watched > 0) watched = 1 - smooth(0.45, 0.65, travelShare(world))
    else watched = 0
    if (watched <= 0) {
      give(watcher)
      watcher = null
      return
    }
    if (!watcher) {
      watcher = take('stalker', 0, true)
      watcher.blend.snap('idle')
    }
    const { warp, skin, root } = watcher
    const { x, z } = WATCHER_AT
    Object.assign(warp, ZERO_WARP)
    warp.tilt = 0.28 + 0.06 * wobble(t * 0.4, 2)
    warp.lookYaw = 0.15 * wobble(t * 0.3, 5)
    warp.lookPitch = 0.12
    warp.reach = 0.2
    warp.eyes = 1.1 + light.flash.value * 0.5
    root.position.set(x, 0, z)
    root.rotation.set(0, 0.1, 0)
    skin.look.set(0.8, 0, 0, 0)
    skin.extra.set(0.95, 0.4, 1.2, watched)
    skin.rim.setRGB(0.14, 0.18, 0.28)
    skin.glow.setRGB(0.75, 0.9, 1)
    probe([x, 0.5, z], skin.low)
    probe([x, 1.5, z], skin.high)
    watcher.pose(0, t, 0)
    shade(watcher, x, z, 0.1)
    actors.count++
  }

  const lurk = (since: number, t: number): void => {
    const hang = hanging(since)
    if (hang <= 0) {
      give(lurker)
      lurker = null
      return
    }
    if (!lurker) {
      lurker = take('stalker', 0, true)
      lurker.blend.snap('idle')
      lurker.carry(false)
    }
    const { warp, skin, root } = lurker
    const x = (LURK_SIDE * (PANE.x0 + PANE.x1)) / 2
    Object.assign(warp, ZERO_WARP)
    warp.tilt = 0.3 * wobble(t * 3, 6)
    warp.twitch = 0.12 * wobble(t * 14, 3)
    warp.stretch = 0.05
    warp.scream = 0.95 + 0.25 * wobble(t * 5, 8)
    warp.eyes = 1.2
    warp.spark = 0.55
    skin.look.set(0, 0, 1, 0)
    skin.extra.set(2.1, 1.3, 1.2, 1)
    skin.rim.setRGB(0.2, 0.22, 0.3)
    skin.glow.setRGB(0.75, 0.9, 1)
    probe([x, 0.5, -0.6], skin.low)
    probe([x, 1.5, -0.6], skin.high)
    skin.high[4].addScaledVector(CABIN_LAMP, light.cabinGain.value)
    skin.high[2].addScaledVector(CABIN_LAMP, light.cabinGain.value * 0.5)
    skin.high[3].addScaledVector(CABIN_LAMP, light.cabinGain.value * 0.35)
    root.position.set(x, 3, FACE_AT)
    root.rotation.set(0, 0, Math.PI)
    lurker.pose(0, t, 0)
    lurker.headAt(face)
    const height = mix(LURK_HEIGHT.hidden, LURK_HEIGHT.hung, hang)
    root.position.x += x - face.x
    root.position.y += height - face.y
    root.position.z += FACE_AT - face.z
    root.updateMatrixWorld(true)
    for (const left of SIDES) {
      const lift = 1 - slapping(since, left)
      const palm = palmBelow(LURK_SIDE, left, height, lift)
      lurker.palm(left, target.set(palm.x, palm.y, palm.z), 1, 0.12, DOWN)
      if (lift <= 0 && hang > 0.5) actors.contacts.push({ key: 0, x: palm.x, y: palm.y - 0.085, left, down: true })
    }
    actors.mouth = lurker.headAt(mouth)
    actors.count++
  }

  const actors: Actors = {
    group,
    nearest: 8,
    lead: null,
    count: 0,
    contacts: [],
    mouth: null,
    feet() {
      const first = live.values().next().value
      if (!first) return []
      return [...first.seen.footAt(true, left).toArray(), ...first.seen.footAt(false, right).toArray()]
    },
    async warm(casts, ready, hidden = false) {
      const rigs = casts.map((who) => take(who, 0, true))
      for (const rig of rigs) {
        rig.pose(0, 0, 0)
        if (hidden) group.remove(rig.root)
      }
      try {
        await ready(rigs.map((rig) => rig.root))
      } finally {
        for (const rig of rigs) {
          if (hidden) group.add(rig.root)
          give(rig)
        }
      }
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
    place({ world, visitors, blend, dt, camera, lit, exit: end }) {
      const t = light.time.value
      strength = mix(1.2, 0.9, clamp(world.index / Math.max(1, world.stops.length - 1)))
      actors.nearest = 8
      actors.lead = null
      actors.count = 0
      actors.contacts.length = 0
      actors.mouth = null
      for (const c of light.casters.value) c.w = 0
      cast = 0
      exit = end
      watch(world, t, visitors === world.visitors)
      lurk(visitors === world.coming ? sinceSnag(world, world.clock - (1 - blend) * STEP) : -1, t)
      for (const actor of live.values()) actor.used = false

      for (const v of visitors) {
        const killer = world.killer === v
        if (!inView(v, world)) continue
        const actor = live.get(v.id) ?? enlist(v)
        actor.used = true
        const x = mix(v.lastX, v.x, blend)
        const z = mix(v.lastZ, v.z, blend)
        const yaw = mix(v.lastYaw, v.yaw, blend)
        const stride = mix(v.lastStride, v.stride, blend)
        const rig = actor.seen

        if (killer) {
          actor.lunge += dt
          const k = smooth(0.02, 0.08, world.clock)
          const bite = swallowed(world.clock)
          const entry = entering(entranceOf(world.seed, world.retries), world.clock)
          const snarl = smooth(0.5, 0.58, world.clock)
          drive(rig, 'grab', actor, dt)
          dress(rig, v, x, z, t, 1, false)
          Object.assign(rig.warp, {
            tilt: 0.12 * wobble(t * 12, 3),
            stretch: 0.1,
            reach: 0.1,
            swell: 0.1,
            scream: 0.8 + 0.35 * snarl + 0.15 * wobble(t * 9, 7),
            eyes: 0.75 - 0.4 * bite,
            spark: 0.34,
          })
          rig.warp.twitch = wobble(t * 25, 5) * (0.1 + 0.14 * snarl)
          rig.skin.look.set(0, 0.04, 1, 0)
          rig.skin.extra.set(1.4, 1, 1, 1)
          rig.root.position.set(x, 0, z)
          rig.root.rotation.set(0, 0, entry.roll)
          rig.root.visible = world.clock >= SEEN_AT - 0.03
          rig.pose(stride, t, world.clock)
          rig.stare(0.14 * wobble(t * 12, 3), 0.1 * wobble(t * 8, 6), 1)
          rig.headAt(face)
          const shake = 0.012 + 0.012 * snarl
          const chin = bite * 0.07 - 0.05
          rig.root.position.x +=
            (camera.position.x + entry.x - Math.sin(entry.roll) * chin - face.x) * k + wobble(t * 25, 1) * shake
          rig.root.position.y +=
            (camera.position.y + entry.y + Math.cos(entry.roll) * chin - face.y) * k + wobble(t * 25, 2) * shake
          rig.root.position.z += (camera.position.z - gapToLens(world.clock) - face.z) * k
          rig.root.updateMatrixWorld(true)
          for (const left of SIDES) {
            const out = left ? 1 : -1
            target.copy(camera.position)
            target.x += out * (left ? 0.24 : 0.21) + wobble(t * 7, out + 3) * 0.02
            target.y += (left ? -0.22 : -0.13) + wobble(t * 7, out + 9) * 0.03
            target.z -= left ? 0.34 : 0.27
            rig.palm(left, target, smooth(0.12, 0.3, world.clock), 0.42)
          }
          rig.carry(false)
          const lamp = (0.3 + 0.7 * light.cabinGain.value) * (1 - 0.75 * bite * bite)
          for (const c of rig.skin.high) c.setScalar(0.12 * lamp)
          rig.skin.high[4].set(1.15, 1.02, 0.92).multiplyScalar(lamp)
          rig.skin.high[3].set(1, 0.8, 0.66).multiplyScalar(lamp)
          if (actor.mirrored) actor.mirrored.root.visible = false
          actors.nearest = 0.8
          actors.count = 1
          actor.fresh = false
          continue
        }

        const clip = clipFor(v)
        actor.clock = v.halted ? v.since : actor.clock + dt
        const looking = glance(v) > 0
        const human = !isMonster(v) || (isMimic(v) && v.shown === 0)
        const watching =
          !looking && human && (v.state === 'boarding' || (v.state === 'walking' && !v.running && z > -3.5))
        const snapping = v.state === 'barred' && isMonster(v) && !v.halted
        actor.struck = snapping && !actor.caged
        if (actor.struck) actor.lunge = 0.25
        actor.caged = snapping
        if (clip === 'lunge') actor.lunge += dt
        const quick = v.running || v.pause > 0 ? 9 : 5
        const told = settingOff(v)
        if (told >= 1) {
          give(actor.cover)
          actor.cover = null
        }
        const stepRig = (r: Rig): void => {
          const mirror = r === actor.mirrored
          drive(r, mirror && clip === 'walk' ? 'creep' : clip, actor, dt)
          r.root.position.set(x, 0, z)
          r.root.rotation.set(0, yaw, 0)
          dress(r, v, x, z, t, lit, mirror)
          if (r === rig) {
            const toEye = clamp(angle(Math.atan2(camera.position.x - x, camera.position.z - z) - yaw), -0.9, 0.9)
            const gaze = watching ? toEye * 0.7 : r.warp.lookYaw
            actor.gaze = actor.fresh ? gaze : approach(actor.gaze, gaze, quick, dt)
            actor.nod = actor.fresh ? (watching ? 0.08 : 0) : approach(actor.nod, watching ? 0.08 : 0, 5, dt)
            actor.chest = actor.fresh ? r.warp.chest : approach(actor.chest, r.warp.chest, quick * 0.8, dt)
            actor.lean = actor.fresh ? r.warp.lean : approach(actor.lean, r.warp.lean, 5, dt)
          }
          if (!mirror) {
            r.warp.lookYaw = actor.gaze
            r.warp.lookPitch = actor.nod
            r.warp.chest = actor.chest
            r.warp.lean = actor.lean
          }
          if (r === actor.cover) r.skin.extra.w *= 1 - told
          r.pose(stride, actor.clock, clip === 'pry' ? prySince(v) : actor.lunge)
          if (r === rig && v.state === 'barred') {
            if (isMonster(v)) assault(rig, v, actor)
            if (v.halted) actors.mouth = rig.headAt(mouth)
          }
        }
        stepRig(rig)
        if (actor.cover) stepRig(actor.cover)
        if (actor.mirrored) stepRig(actor.mirrored)
        actor.fresh = false
        shade(rig, x, z, yaw, v.tell === 'hollow' ? 1 - told : undefined)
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
          give(actor.cover)
          give(actor.mirrored)
          live.delete(id)
        }
    },
  }
  return actors
}
