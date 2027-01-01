import { Color, PerspectiveCamera, Scene, Vector3 } from 'three'
import { isMonster } from '../sim/route.ts'
import type { Mood, SimEvent, World } from '../sim/types.ts'
import { currentStop } from '../sim/world.ts'
import { createActors } from './actors.ts'
import { createAir, FALL_TIME } from './air.ts'
import { loadAssets } from './assets.ts'
import { createCabin } from './cabin.ts'
import type { BakeInfo } from './field.ts'
import { createFloor } from './floor.ts'
import { createLight } from './light.ts'
import { createOptics, MAIN_ONLY, type Report } from './optics.ts'
import { createSurfaces } from './surface.ts'

interface MoodLook {
  tint: [number, number, number]
  wall: [number, number, number]
  lamps: [number, number, number, number]
  base: number
  fog: number
}

const LOOKS: Readonly<Record<Mood, MoodLook>> = {
  calm: { tint: [1, 1, 1], wall: [1, 1, 1], lamps: [1, 1, 0.5, 0.15], base: 1, fog: 0.03 },
  cold: { tint: [0.7, 0.9, 1.35], wall: [0.85, 0.95, 1.1], lamps: [0.9, 1, 0.3, 0.2], base: 1.2, fog: 0.04 },
  alarm: { tint: [1.5, 0.35, 0.25], wall: [1.05, 0.9, 0.85], lamps: [1, 1, 0.8, 0.5], base: 1, fog: 0.04 },
  dark: { tint: [1.25, 0.95, 0.7], wall: [1.1, 0.95, 0.8], lamps: [1.1, 0.8, 0.1, 0], base: 1.3, fog: 0.05 },
}

export type Layer = 'baked' | 'probes' | 'mirror' | 'live'

interface Stage {
  info: BakeInfo
  handle(event: SimEvent, world: World): void
  draw(world: World, blend: number, dt: number, paint?: boolean): void
  resize(): void
  report(): Report
  toggle(layer: Layer, on: boolean): void
  onDrip(listener: (x: number, z: number) => void): void
}

const EYE = new Vector3(0.1, 1.32, 1.6)
const noise = (t: number): number => {
  const v = Math.sin(Math.floor(t) * 91.7 + 13.1) * 43758.5453
  return v - Math.floor(v)
}
const approach = (from: number, to: number, rate: number, dt: number): number =>
  from + (to - from) * (1 - Math.exp(-rate * dt))

export async function createStage(canvas: HTMLCanvasElement, progress: (share: number) => void): Promise<Stage> {
  const assets = await loadAssets(8, progress)
  const light = createLight(assets.info)
  const optics = createOptics(canvas, light)
  const scene = new Scene()
  scene.background = new Color(0, 0, 0)
  const camera = new PerspectiveCamera(62, 1, 0.05, 40)
  camera.layers.enable(MAIN_ONLY)
  camera.position.copy(EYE)
  const surfaces = createSurfaces(assets, light, optics.anisotropy)
  const floor = createFloor(assets, light, surfaces.shared, surfaces.bakedOn, optics.reflection)
  const cabin = createCabin(assets, surfaces)
  const actors = createActors(assets.cast, light, surfaces.probe, surfaces.shared)
  const air = createAir(light, assets.info.lamps)
  scene.add(surfaces.world, floor.mesh, cabin.group, actors.group, air.group)

  let look = LOOKS.calm
  let mood: Mood = 'calm'
  let power = 0
  let since = 0
  let shake = 0
  let rattle = 0
  let pressed = 0
  let dread = 0
  let stutter = 0
  let storm = -10
  let nextStorm = 6
  let fade = 0
  let live = 1
  let curtain = 1
  let dripListener: (x: number, z: number) => void = () => undefined
  const landed = air.drips.map(() => 0)
  const aim = new Vector3()

  const resize = (): void => {
    optics.resize(camera)
    const aspect = camera.aspect
    const needed = (2 * Math.atan(Math.tan((25 * Math.PI) / 180) / aspect) * 180) / Math.PI
    camera.fov = Math.min(74, Math.max(56, needed))
    EYE.x = aspect < 1 ? 0 : 0.1
    camera.updateProjectionMatrix()
    air.scale.value = optics.reflection.height / (2 * Math.tan((camera.fov * Math.PI) / 360))
  }
  resize()

  return {
    info: assets.info,
    resize,
    report: () => optics.report(),
    onDrip(listener) {
      dripListener = listener
    },
    toggle(layer, on) {
      const v = on ? 1 : 0
      if (layer === 'baked') surfaces.bakedOn.value = v
      if (layer === 'probes') surfaces.probesOn.value = v
      if (layer === 'mirror') floor.mirrorOn.value = v
      if (layer === 'live') live = v
    },
    handle(event, world) {
      switch (event.type) {
        case 'start':
          pressed = 1
          break
        case 'arrive':
          mood = event.stop.mood
          look = LOOKS[mood]
          power = 0
          since = 0
          surfaces.wallTint.setRGB(...look.wall)
          light.hallTint.value.setRGB(...look.tint)
          floor.shift.value = world.index * 3.7
          floor.flood.value = -0.08 + (world.index / world.stops.length) * 0.25
          surfaces.damp.value = 0.4 + (world.index / world.stops.length) * 0.6
          shake = Math.max(shake, 0.25)
          break
        case 'step': {
          const v = event.visitor
          const side = Math.floor(v.stride) % 2 ? 0.1 : -0.1
          floor.splash(v.x + side, v.z + 0.1, v.running ? 1.4 : 1)
          break
        }
        case 'reveal':
          stutter = event.visitor.tell === 'mirror' || event.visitor.tell === 'hollow' ? 0 : 0.45
          break
        case 'close':
          pressed = 1
          break
        case 'shut':
          shake = Math.max(shake, 0.5)
          rattle = 0.6
          break
        case 'pound':
          shake = 1.2
          rattle = 1.5
          break
        case 'leave':
          shake = Math.max(shake, 0.3)
          break
        case 'caught':
          shake = 1.5
          break
        case 'escaped':
          light.hallTint.value.setRGB(1.5, 1.15, 0.8)
          look = LOOKS.calm
          mood = 'calm'
          power = 1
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
      curtain = phase === 'title' ? 1 : Math.max(0, curtain - dt * 1.6)
      const door = Math.max(curtain, world.lastDoor + (world.door - world.lastDoor) * blend)
      light.door.value = door * door * (3 - 2 * door)

      const lead = world.visitors.find((v) => v.state === 'walking')
      const idle = phase === 'title' || phase === 'escaped'
      const wake = idle || (lead ? lead.z > -7 : since > 1.6)
      if ((phase === 'open' || phase === 'opening' || idle) && wake) power = Math.min(1, power + dt * 2.2)
      let level = power
      if (power > 0 && power < 1) level = noise(t * 22) > 0.45 ? power : 0.05
      stutter = Math.max(0, stutter - dt)
      if (stutter > 0) level *= noise(t * 30) > 0.5 ? 1 : 0.1
      const idleFlicker = noise(t * 0.7) > 0.8 && noise(t * 16) > 0.5 ? 0.4 : 1
      const pulse = mood === 'alarm' ? 0.65 + 0.35 * Math.sin(t * 6) : 1
      const [a, b, c, d] = look.lamps
      light.lamps.value.set(a * level * pulse, b * level * pulse * idleFlicker, c * level * pulse, d * level)

      if (t > nextStorm) {
        storm = t
        nextStorm = t + 7 + Math.random() * 9
      }
      const s = t - storm
      light.flash.value =
        phase === 'escaped' || s > 0.8 ? 0 : (s < 0.08 ? 1 : s < 0.16 ? 0.2 : Math.exp(-(s - 0.16) * 6) * 0.8) * 1.2

      const caught = phase === 'caught' || phase === 'dead'
      light.baseGain.value = approach(
        light.baseGain.value,
        phase === 'escaped' ? 3.5 : look.base,
        phase === 'escaped' ? 1.2 : 3,
        dt,
      )
      let cabinLevel = 0.7
      if (phase === 'travel') cabinLevel = 0.75 + 0.08 * Math.sin(t * 13)
      if (rattle > 0.7) cabinLevel = noise(t * 25) > 0.4 ? 1 : 0.3
      if (caught) cabinLevel = noise(t * 20) > 0.5 ? 1.2 : 0.2
      light.cabinGain.value = cabinLevel
      light.fog.value = look.fog
      light.beam.value = live * (caught ? 0 : 0.9 * (0.3 + 0.7 * power))
      surfaces.dawn.value = approach(surfaces.dawn.value, phase === 'escaped' ? 1 : 0, 1.2, dt)

      const threat = world.visitors.some(
        (v) => v.state === 'walking' && isMonster(v) && v.shown > 0 && v.tell !== 'mirror' && v.tell !== 'hollow',
      )
      dread = approach(dread, caught ? 1 : threat ? 0.6 : 0, threat || caught ? 6 : 2, dt)
      shake = approach(shake, 0, 5, dt)
      rattle = approach(rattle, 0, 2.2, dt)
      pressed = approach(pressed, 0, 8, dt)

      const hum = phase === 'travel' ? 0.004 : 0.0015
      const jolt = shake * 0.02
      camera.position.set(
        EYE.x + Math.sin(t * 0.7) * 0.006 + (Math.random() - 0.5) * jolt,
        EYE.y + Math.sin(t * 1.3) * 0.005 + Math.sin(t * 47) * hum + (Math.random() - 0.5) * jolt,
        EYE.z - dread * 0.12,
      )
      aim.set(EYE.x, camera.aspect < 1 ? 0.75 : 1.0, -6)
      camera.lookAt(aim)
      camera.rotateZ((Math.random() - 0.5) * jolt * 0.5)

      air.drips.forEach((drip, i) => {
        const cycle = Math.floor(t * drip.rate + drip.phase - FALL_TIME * drip.rate)
        if (cycle !== landed[i]) {
          landed[i] = cycle
          if (floor.splash(drip.x, drip.z, 0.6) && door > 0.5) dripListener(drip.x, drip.z)
        }
      })

      actors.place(world, blend, camera, Math.min(1, power * 1.5))
      cabin.set(door, rattle, pressed, phase === 'open' ? 1 : 0, t)
      const stop = currentStop(world)
      cabin.show(
        String(Math.round(world.floor)),
        phase === 'travel',
        world.saved.length,
        world.total,
        caught || (stop?.mood === 'alarm' && phase === 'open'),
      )
      surfaces.update()
      floor.update()

      fade = approach(fade, phase === 'dead' ? 0.25 : 1, phase === 'dead' ? 4 : 2, dt)
      const lens = optics.lens
      lens.exposure = assets.info.exposure
      lens.focus = approach(lens.focus, door < 0.3 ? 1.8 : Math.max(2.5, actors.nearest), 4, dt)
      lens.dread = dread
      lens.fade = fade
      lens.hurt = phase === 'caught' ? Math.min(1, 0.4 + world.clock) : approach(lens.hurt, 0, 3, dt)
      lens.dawn = surfaces.dawn.value
      if (paint) optics.draw(scene, camera, floor.mesh)
    },
  }
}
