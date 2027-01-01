import { Color, Group, Scene, Vector3 } from 'three'
import type { Angle } from '../debug.ts'
import { approach, hash, mix, smooth } from '../math.ts'
import { GROUND_FLOOR, isMonster } from '../sim/route.ts'
import type { Mood, SimEvent, World } from '../sim/types.ts'
import { currentStop, TRAVEL_TIME } from '../sim/world.ts'
import { createActors } from './actors.ts'
import { createAir, FALL_TIME } from './air.ts'
import { loadAssets, type Place } from './assets.ts'
import { createCabin } from './cabin.ts'
import { createDirector } from './camera.ts'
import { createFloor } from './floor.ts'
import { createLight } from './light.ts'
import { LOOKS } from './moods.ts'
import { createOptics, FLOOR_ONLY, MAIN_ONLY, type Report } from './optics.ts'
import { CAST } from './people.ts'
import { isWet, LOBBY_POOLS, MOST_POOLS, puddleFor, TITLE_POOLS, type Pool } from './puddles.ts'
import { createRig, type Maker } from './rig.ts'
import { createShadows } from './shadows.ts'
import { loadSprites } from './sprite.ts'
import { createSurfaces } from './surface.ts'

export type Layer = 'baked' | 'probes' | 'mirror' | 'live' | 'smooth' | 'grain'

interface Stage {
  lobby: Promise<void>
  handle(event: SimEvent, world: World): void
  draw(world: World, blend: number, dt: number, paint?: boolean): void
  resize(): void
  report(): Report
  toggle(layer: Layer, on: boolean): void
  onDrip(listener: (x: number, z: number) => void): void
  onStorm(listener: (near: number) => void): void
  direct(angle: Angle | null): void
  strike(): void
  feet(): number[]
}

interface Scenery {
  place: Place
  group: Group
  floor: ReturnType<typeof createFloor>
  air: ReturnType<typeof createAir>
}

const GRAIN = 0.018

const flicker = (t: number, rate: number): number => (hash(t * rate) > 0.45 ? 1 : 0.1)

function lightning(s: number): number {
  if (s < 0 || s > 1) return 0
  if (s < 0.08) return 1
  if (s < 0.16) return 0.2
  return Math.exp(-(s - 0.16) * 6) * 0.8
}

export async function createStage(
  canvas: HTMLCanvasElement,
  progress: (share: number) => void,
  flat = false,
): Promise<Stage> {
  const light = createLight()
  const optics = createOptics(canvas, light)
  const assets = await loadAssets(optics.anisotropy, progress, !flat)
  const scene = new Scene()
  const black = new Color(0, 0, 0)
  scene.background = black
  const director = createDirector()
  const { camera } = director
  camera.layers.enable(MAIN_ONLY)
  camera.layers.enable(FLOOR_ONLY)
  const surfaces = createSurfaces(assets.hall, light, optics.anisotropy)
  const shadows = createShadows(light)
  let mirrorOn = 1

  const build = (place: Place): Scenery => {
    const below = place !== assets.hall
    const floor = createFloor(
      place,
      light,
      surfaces.bakedOn,
      optics.mirrors,
      below ? LOBBY_POOLS : TITLE_POOLS,
      below ? 0.9 : 0,
      below ? LOBBY_POOLS.length : MOST_POOLS,
    )
    floor.mirrorOn.value = mirrorOn
    const air = createAir(light, place.info)
    const group = new Group()
    group.add(surfaces.dress(place), floor.mesh, air.group)
    scene.add(group)
    return { place, group, floor, air }
  }
  const hall = build(assets.hall)
  const pour = (pools: readonly Pool[]): void => {
    hall.floor.fill(pools)
    hall.air.dripOver((x, z) => isWet(x, z, pools))
  }
  pour(TITLE_POOLS)
  let lobby: Scenery | null = null
  let here = hall

  const make: Maker = flat
    ? await loadSprites(light)
    : (cast, layer, casts) => {
        const model = assets.models.get(cast)
        if (!model) throw Error(`No model for ${cast}`)
        return createRig(cast, model, light, layer, casts)
      }
  const cabin = createCabin(assets.hall, surfaces)
  const actors = createActors(make, light, surfaces.probe)
  scene.add(cabin.group, actors.group)

  let look = LOOKS.calm
  let mood: Mood = 'calm'
  let power = 0
  let since = 0
  let rattle = 0
  let pressed = 0
  let ready = 0
  let dread = 0
  let stutter = 0
  let storm = -10
  let nextStorm = 9
  let fade = 0
  let live = 1
  let curtain = 1.6
  let dawn = 0
  let dripListener: (x: number, z: number) => void = () => undefined
  let stormListener: (near: number) => void = () => undefined
  let stormNear = 0.5
  let hush = 0.35
  const strike = (near: number, wait: number): void => {
    storm = light.time.value
    stormNear = near
    nextStorm = storm + wait
    stormListener(near)
  }
  const landed = hall.air.drips.map(() => 0)
  const spot = new Vector3()
  const keyGoal = new Vector3(0, 2.6, -4)
  const lens = optics.lens
  lens.grain = GRAIN

  const dress = (next: Mood | 'dawn'): void => {
    look = LOOKS[next]
    surfaces.wallTint.setRGB(...look.wall)
    light.hallTint.value.setRGB(...look.tint)
    light.baseTint.value.setRGB(...look.back)
    light.fogColor.value.setRGB(...look.fogColor)
    light.fog.value = look.fog
  }
  dress('calm')

  const enter = (next: Scenery): void => {
    if (here === next) return
    here.group.visible = false
    here = next
    here.group.visible = true
    surfaces.use(here.place)
    const { sky, info } = here.place
    scene.background = sky ?? black
    scene.backgroundRotation.y = info.sky?.yaw ?? 0
    scene.backgroundIntensity = info.sky?.intensity ?? 1
    actors.exit = info.exit
    director.snap()
    if (next === lobby) {
      dress('dawn')
      surfaces.damp.value = 0.15
      power = 1
    } else dress(mood)
    light.baseGain.value = look.base
  }

  const fit = (): void => {
    here.air.scale.value = optics.mirrors.size.y / (2 * Math.tan((camera.fov * Math.PI) / 360))
  }
  const resize = (): void => {
    optics.resize(camera)
    director.frame(camera.aspect)
    fit()
  }
  resize()
  actors.warm(CAST, () => optics.draw(scene, camera, (renderer) => shadows.draw(renderer, scene)))
  const arrived = assets.lobby.then((place) => {
    lobby = build(place)
    lobby.group.visible = false
  })
  arrived.catch(() => undefined)

  return {
    lobby: arrived,
    feet: () => actors.feet(),
    direct: (angle) => director.direct(angle),
    strike() {
      strike(1, 12)
    },
    onStorm(listener) {
      stormListener = listener
    },
    resize,
    report: () => optics.report(),
    onDrip(listener) {
      dripListener = listener
    },
    toggle(layer, on) {
      const v = on ? 1 : 0
      if (layer === 'baked') surfaces.bakedOn.value = v
      if (layer === 'probes') surfaces.probesOn.value = v
      if (layer === 'mirror') {
        mirrorOn = v
        for (const set of [hall, lobby]) if (set) set.floor.mirrorOn.value = v
      }
      if (layer === 'live') live = v
      if (layer === 'smooth') lens.smooth = on
      if (layer === 'grain') lens.grain = GRAIN * v
    },
    handle(event, world) {
      switch (event.type) {
        case 'start':
          pressed = 1
          break
        case 'arrive': {
          enter(hall)
          mood = event.stop.mood
          dress(mood)
          power = 0
          since = 0
          const depth = world.index / world.stops.length
          hall.floor.shift.value = world.index * 3.7
          pour(event.stop.puddle ? puddleFor(world.index) : [])
          surfaces.damp.value = (event.stop.puddle ? 0.5 : 0.2) + depth * 0.3
          director.jolt(0.2)
          if (mood === 'blackout' || mood === 'dark' || world.index === world.stops.length - 1)
            nextStorm = Math.min(nextStorm, light.time.value + 1.1)
          break
        }
        case 'step': {
          const v = event.visitor
          actors.footfall(v, spot)
          const strength = v.gait === 'run' ? 1.5 : 1
          if (here.floor.splash(spot.x, spot.z, strength) && (v.gait === 'run' || v.z > -5))
            here.air.burst(spot.x, spot.z, strength)
          break
        }
        case 'reveal':
          stutter = 0.45
          if (mood === 'blackout' && light.time.value - storm > 0.5) strike(1, 3)
          break
        case 'close':
          pressed = 1
          break
        case 'shut':
          director.jolt(0.5)
          rattle = 0.6
          break
        case 'pound':
          director.jolt(1.2)
          rattle = 1.5
          break
        case 'knock':
          rattle = Math.max(rattle, 0.35)
          break
        case 'leave':
          director.jolt(0.25)
          director.cut(world.index)
          if (world.index < world.stops.length) enter(hall)
          break
        case 'caught':
          director.jolt(1.5)
          break
        case 'ground':
          if (lobby) enter(lobby)
          else {
            dress('calm')
            light.hallTint.value.setRGB(1.4, 1.1, 0.8)
            power = 1
          }
          director.jolt(0.2)
          break
        default:
          break
      }
    },
    draw(world, blend, dt, paint = true) {
      light.time.value += dt
      const t = light.time.value
      since += dt
      const phase = world.phase
      const out = phase === 'exiting' || phase === 'escaped'
      const last = phase === 'travel' && world.index >= world.stops.length
      const dip = last && lobby ? 1 - Math.sin(Math.PI * Math.min(1, world.clock / TRAVEL_TIME)) * 0.85 : 1
      if ((out || (last && world.clock > TRAVEL_TIME / 2)) && lobby) enter(lobby)
      if (!out && !last) enter(hall)

      curtain = phase === 'title' ? 1.6 : Math.max(0, curtain - dt * 1.4)
      const door = Math.max(Math.min(1, curtain), mix(world.lastDoor, world.door, blend))
      light.door.value = door * door * (3 - 2 * door)

      const lead = world.visitors.find((v) => v.state === 'walking')
      const wake = phase === 'title' || out || (lead ? lead.age > 0.6 || lead.z > -6.5 : since > 1.6)
      if ((phase === 'open' || phase === 'opening' || phase === 'title' || out) && wake)
        power = Math.min(1, power + dt * (phase === 'title' ? 1 : 2.2))
      let level = power
      if (phase === 'title') level = smooth(0, 1, power)
      else if (power > 0 && power < 1) level = power * flicker(t, 22)
      stutter = Math.max(0, stutter - dt)
      if (stutter > 0) level *= flicker(t, 30)
      const sputter = !out && phase !== 'title' && hash(t * 0.5, 4) > 0.85 ? flicker(t, 14) * 0.6 + 0.4 : 1
      const pulse = mood === 'alarm' && here === hall ? 0.7 + 0.3 * Math.sin(t * 6) : 1
      const [a, b, c, d] = look.lamps
      hush = approach(hush, phase === 'title' ? 0.35 : 1, 2, dt)
      light.lamps.value.set(a * level * pulse, b * level * pulse, c * level * pulse * sputter * hush, d * level * hush)

      const blackout = mood === 'blackout' && here === hall && !out
      if (t > nextStorm) {
        if (out || here === lobby) nextStorm = t + 8
        else if (blackout) strike(0.8 + Math.random() * 0.2, 2.2 + Math.random() * 1.5)
        else strike(0.3 + Math.random() * 0.7, 8 + Math.random() * 10)
      }
      const bolt = lightning(t - storm) * (blackout ? 1.8 : 0.9 + stormNear * 0.5)
      light.flash.value = out || here === lobby ? 0 : bolt

      const caught = phase === 'caught' || phase === 'dead'
      light.baseGain.value = approach(light.baseGain.value, out && here === hall ? 3 : look.base, 3, dt)
      let cabinLevel = look.cabin
      if (phase === 'travel') cabinLevel *= 0.92 + 0.06 * Math.sin(t * 9)
      if (rattle > 0.7) cabinLevel = hash(t * 25) > 0.4 ? 1 : 0.35
      if (caught) cabinLevel = hash(t * 20) > 0.5 ? 1.2 : 0.25
      light.cabinGain.value = cabinLevel
      const beam = blackout ? 1.5 : 0.6 * (0.3 + 0.7 * power)
      light.beam.value = live * (caught ? 0 : out ? 0.3 : beam)

      const threat = world.visitors.some((v) => v.state === 'walking' && isMonster(v) && v.shown > 0)
      dread = approach(dread, caught ? 1 : threat ? 0.55 : 0, threat || caught ? 6 : 2, dt)
      rattle = rattle < 0.01 ? 0 : approach(rattle, 0, 2.2, dt)
      pressed = approach(pressed, 0, 8, dt)
      ready = approach(ready, phase === 'open' || phase === 'opening' ? 1 : 0, 8, dt)

      if (here === hall)
        hall.air.drips.forEach((drip, i) => {
          const cycle = Math.floor(t * drip.rate + drip.phase - FALL_TIME * drip.rate)
          if (cycle !== landed[i]) {
            landed[i] = cycle
            if (hall.floor.splash(drip.x, drip.z, 0.6) && door > 0.5) dripListener(drip.x, drip.z)
          }
        })

      const seen = blackout ? Math.min(1, 0.55 + light.flash.value) : 1
      actors.place(world, blend, dt, camera, Math.min(1, power * 1.5) * seen)
      director.update(world, actors.lead, dread, t, dt)
      fit()

      const subject = actors.lead
      if (out) {
        keyGoal.set(0.8, 3.2, actors.exit - 1)
        shadows.aim.set(0, 0, -3.5)
      } else if (subject) {
        keyGoal.set(subject.x * 0.5 + 0.75, 2.55, Math.min(-0.3, subject.z + 1.3))
        shadows.aim.set(subject.x, 0, subject.z - 0.3)
      }
      if (light.key.value < 0.02) light.keyAt.value.copy(keyGoal)
      else light.keyAt.value.lerp(keyGoal, 1 - Math.exp(-8 * dt))
      const keyWanted = caught ? 0 : out ? live * 0.8 : subject ? live * power * (blackout ? 0.35 : 1) : 0
      light.key.value = approach(light.key.value, keyWanted, 6, dt)
      if (light.key.value < 0.005) light.key.value = 0
      shadows.active = live > 0 && actors.count > 0

      cabin.set(door, rattle, pressed, ready, t)
      const stop = currentStop(world)
      const shown = Math.round(world.floor)
      cabin.show(
        shown <= GROUND_FLOOR ? 'G' : String(shown),
        phase === 'travel',
        world.saved.length,
        world.total,
        caught || (stop?.mood === 'alarm' && phase === 'open'),
      )
      surfaces.update()

      fade = approach(fade, phase === 'dead' ? 0.25 : 1, phase === 'dead' ? 4 : 2, dt)
      dawn = approach(dawn, out ? 1 : 0, 1.5, dt)
      lens.exposure = here.place.info.exposure
      lens.focus = approach(lens.focus, door < 0.3 ? 1.8 : out ? 8 : Math.max(3, actors.nearest), 4, dt)
      lens.dread = dread
      lens.fade = fade * dip
      lens.hurt = phase === 'caught' ? Math.min(1, 0.4 + world.clock) : approach(lens.hurt, 0, 3, dt)
      lens.dawn = dawn
      lens.bloom = mix(0.45, 0.6, dawn)
      lens.pull = approach(lens.pull, mix(door < 0.3 ? 0.6 : 0.75, 0.45, dawn), 3, dt)
      camera.updateMatrixWorld()
      spot.set(0, 1.5, here.place.info.exit).project(camera)
      lens.source.set(spot.x * 0.5 + 0.5, spot.y * 0.5 + 0.5)
      lens.beyond = Math.max(2, camera.position.z - here.place.info.exit - (here === lobby ? 3 : 5))
      lens.rays = light.door.value * (here === lobby ? 0.35 : 0.4 + light.flash.value * 0.6)
      spot.set(subject?.x ?? 0, 1.2, subject?.z ?? -5).project(camera)
      lens.centre.x = approach(lens.centre.x, mix(0.5, spot.x * 0.5 + 0.5, 0.6), 2, dt)
      lens.centre.y = approach(lens.centre.y, mix(0.52, spot.y * 0.5 + 0.5, 0.5), 2, dt)
      if (paint) optics.draw(scene, camera, (renderer) => shadows.draw(renderer, scene))
    },
  }
}
