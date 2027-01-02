import {
  BufferGeometry,
  Color,
  Group,
  Material,
  Mesh,
  Points,
  Scene,
  Sprite,
  Texture,
  Vector3,
  type Object3D,
} from 'three'
import type { Angle } from '../debug.ts'
import { approach, hash, mix, smooth } from '../math.ts'
import { isPhone } from '../phone.ts'
import { straining } from '../sim/assail.ts'
import { glide, sinceSnag, SNAG, targetFloor, travelShare, travelSpeed } from '../sim/descent.ts'
import { lampLevel } from '../sim/panel.ts'
import { isMonster } from '../sim/route.ts'
import type { Cast, Side, SimEvent, World } from '../sim/types.ts'
import { currentStop, STEP } from '../sim/world.ts'
import { BLACKOUT_AT, type Contact } from './assault.ts'
import { createActors, type Actors } from './actors.ts'
import { loadAssets, type Place } from './assets.ts'
import { createCabin } from './cabin.ts'
import { createDirector } from './camera.ts'
import { createFloor } from './floor.ts'
import { floorName, levelsAt, mirrorsAbove, STEP_OUT } from './levels.ts'
import { createLight, lift, type Light } from './light.ts'
import { createOptics, FLOOR_ONLY, MAIN_ONLY, type Report } from './optics.ts'
import { CAST } from './people.ts'
import { LOBBY_POOLS, MOST_POOLS, TITLE_POOLS } from './puddles.ts'
import { createRig, type Maker } from './rig.ts'
import { createShadows } from './shadows.ts'
import { snagLight, stuck } from './snag.ts'
import { loadSprites } from './sprite.ts'
import { createStorey, type Storey } from './storey.ts'
import { createSurfaces } from './surface.ts'
import { forget, picturesIn, picturesOf, warm, type Turn } from './warm.ts'

export type Layer = 'baked' | 'probes' | 'mirror' | 'live' | 'smooth' | 'grain' | 'contact'

interface Stage {
  ready: Promise<void>
  hurry(): Promise<void>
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
  sideAt(event: PointerEvent): Side | null
  hover(side: Side | null): void
  dispose(): void
}

interface Shell {
  group: Group
  floor: ReturnType<typeof createFloor>
}

interface Troupe {
  light: Light
  actors: Actors
  at: Storey
}

const GRAIN = 0.018
const NO_FLOOR = Infinity
const atOnce: Turn = () => Promise.resolve()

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
  const phone = isPhone()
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
  const stock = { concrete: surfaces.surface(assets.hall, 'pilaster'), steel: assets.hall.metal }
  let mirrorOn = 1

  const storeys: Storey[] = []
  const shadowLights: Light[] = [light]
  const build = (place: Place): Storey => {
    const storey = createStorey(place, surfaces, optics.mirrors, stock)
    storey.group.visible = false
    scene.add(storey.group)
    storeys.push(storey)
    shadowLights.push(storey.finish.light)
    return storey
  }
  const enclose = (place: Place): Shell => {
    const below = place !== assets.hall
    const floor = createFloor(
      place,
      light,
      surfaces.bakedOn,
      optics.mirrors,
      below ? LOBBY_POOLS : TITLE_POOLS,
      below ? 0.9 : 0,
      below ? LOBBY_POOLS.length : MOST_POOLS,
      true,
    )
    const group = new Group()
    group.add(surfaces.dress(place, surfaces.home, ['cabin']).cabin, floor.mesh)
    scene.add(group)
    return { group, floor }
  }
  const halls = [build(assets.hall), build(assets.hall)]
  const shells = [enclose(assets.hall)]
  let shell = shells[0]
  let lobby: Storey | null = null
  let here = halls[0]
  let below: Storey | null = null
  here.group.visible = true

  const makerFor: (light: Light) => Maker = flat
    ? await loadSprites()
    : (light) => (who, layer, casts) => {
        const model = assets.models.get(who)
        if (!model) throw Error(`No model for ${who}`)
        return createRig(who, model, light, layer, casts)
      }
  const assemble = (): Troupe => {
    const { light } = surfaces.finish(assets.hall)
    const actors = createActors(makerFor(light), light, (at, out, gain) => troupe.at.finish.probe(at, out, gain))
    const troupe: Troupe = { light, actors, at: here }
    scene.add(actors.group)
    return troupe
  }
  let front = assemble()
  let back = assemble()
  shadowLights.push(front.light, back.light)
  const cabin = createCabin(assets.hall, surfaces)
  scene.add(cabin.group)
  const follow = (troupe: Troupe, storey: Storey): void => {
    const { light, actors } = troupe
    const { light: own } = storey.finish
    troupe.at = storey
    light.copy(own)
    lift(light, own.rise.value)
    actors.group.position.y = own.rise.value
    actors.group.updateMatrixWorld()
  }

  let rattle = 0
  let ready = 0
  let dread = 0
  let stutter = 0
  let storm = -10
  let nextStorm = 9
  let fade = 0
  let live = 1
  let curtain = 1.6
  let dawn = 0
  let outside = false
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
  const spot = new Vector3()
  const keyGoal = new Vector3(0, 2.6, -4)
  const glowState = { t: 0, dt: 0, title: false, stutter: 0, hush: 0, base: 1 }
  const allContacts: Contact[] = []
  const syncCasters = ({ at, light: source }: Troupe): void => {
    const dest = at.finish.light.casters.value
    const from = source.casters.value
    for (let i = 0; i < dest.length; i++) dest[i].copy(from[i])
  }
  const lens = optics.lens
  lens.grain = GRAIN
  lens.contact = phone ? 0 : 1

  const sky = (storey: Storey): void => {
    const { sky: map, info } = storey.place
    scene.background = map ?? black
    scene.backgroundRotation.y = info.sky?.yaw ?? 0
    scene.backgroundIntensity = info.sky?.intensity ?? 1
  }
  const occupy = (next: Storey): void => {
    here = next
    here.group.visible = true
    here.raise(0, false)
    surfaces.home.use(here.place)
    shell.group.visible = false
    shell = shells[here.dawn ? 1 : 0]
    shell.group.visible = true
    sky(here)
  }
  const spare = (): Storey => (here === halls[0] ? halls[1] : halls[0])

  const depart = (world: World): void => {
    const count = world.stops.length
    if (below) {
      below.group.visible = false
      below = null
    }
    if (outside) director.snap()
    outside = false
    const from = world.index - 1
    if (here.dawn || here.index !== from) {
      here.group.visible = false
      const start = halls.includes(here) ? here : halls[0]
      start.settle(from, world.stops[from] ?? null, count)
      start.power = 1
      occupy(start)
    }
    const next = world.index >= count && lobby ? lobby : spare()
    next.settle(world.index, world.stops[world.index] ?? null, count)
    next.shaft.mark(floorName(targetFloor(world)))
    next.group.visible = true
    next.raise(-next.build.pitch, true)
    here.raise(0, true)
    below = next
    if (next.dawn) sky(next)
  }
  const land = (): void => {
    if (!below) return
    here.group.visible = false
    here.raise(0, false)
    const next = below
    below = null
    ;[front, back] = [back, front]
    occupy(next)
  }

  const fit = (): void => {
    const scale = optics.mirrors.size.y / (2 * Math.tan((camera.fov * Math.PI) / 360))
    for (const storey of storeys) storey.air.scale.value = scale
  }
  const resize = (): void => {
    optics.resize(camera)
    director.frame(camera.aspect)
    fit()
  }
  resize()
  const paint = (holder: Storey): void => {
    const other = below ? (holder === here ? below : here) : null
    const away = holder === here ? back : front
    optics.plane = holder.finish.light.rise.value
    optics.draw(
      scene,
      camera,
      (renderer) => {
        back.actors.group.visible = false
        shadows.draw(renderer, scene, front.light, shadowLights)
        back.actors.group.visible = true
      },
      (on) => {
        if (other) other.group.visible = !on
        away.actors.group.visible = !on
      },
    )
  }
  light.copy(here.finish.light)
  front.light.copy(here.finish.light)
  back.light.copy(here.finish.light)
  const lent = new Set([stock.concrete, stock.steel].flatMap((surface) => [surface.color, surface.normal, surface.arm]))
  await front.actors.warm(flat ? CAST : ['stalker'], async (roots) => {
    const bootRoots = [halls[0].group, shells[0].group, cabin.group, ...roots]
    await optics.warmBatch(scene, bootRoots)
    if (phone) forget([...picturesIn(bootRoots)].filter((map) => !lent.has(map)))
  })
  paint(here)
  let hurried = false
  let disposed = false
  const turn: Turn = () => (hurried ? atOnce() : new Promise((done) => requestAnimationFrame(() => done())))
  let warmQueue = Promise.resolve()
  const enqueueResident = (who: Cast): void => {
    warmQueue = warmQueue.then(async () => {
      if (disposed) return
      await turn()
      if (disposed) return
      await front.actors.warm(
        [who],
        async (roots) => {
          if (disposed) return
          await optics.warmBatch(roots[0], roots)
          if (phone) forget(picturesIn(roots))
        },
        true,
      )
    })
  }
  const castReady: Promise<void> = flat ? Promise.resolve() : assets.loadCast(enqueueResident).then(() => warmQueue)
  const warmStamps = async (): Promise<void> => {
    await turn()
    while (!disposed && cabin.glass.warmStamp()) await turn()
  }
  warmStamps().catch(() => undefined)
  let lobbyWork: Promise<void> | null = null
  const startLobby = (): Promise<void> => {
    lobbyWork ??= assets
      .loadLobby()
      .then(async (place) => {
        await castReady.catch(() => undefined)
        if (disposed) return
        const storey = build(place)
        const extra = enclose(place)
        extra.group.visible = false
        fit()
        await warm([storey.group, extra.group], place.sky, optics.oven, turn)
        if (disposed) return
        if (phone) forget([...picturesIn([storey.group, extra.group]), ...(place.sky ? [place.sky] : [])])
        shells.push(extra)
        lobby = storey
      })
      .catch(() => undefined)
    return lobbyWork
  }
  castReady
    .then(() => {
      if (disposed) return
      return startLobby()
    })
    .catch(() => undefined)
    .finally(() => {
      if (!disposed) optics.dropSpeck()
    })

  return {
    ready: castReady,
    hurry() {
      hurried = true
      return Promise.all([castReady, startLobby()]).then(() => {
        if (!disposed) optics.dropSpeck()
      })
    },
    dispose() {
      if (disposed) return
      disposed = true
      const geometries = new Set<{ dispose(): void }>()
      const materials = new Set<Material>()
      const textures = new Set<Texture>()
      const collectMaterial = (mat: Material): void => {
        if (materials.has(mat)) return
        materials.add(mat)
        for (const map of picturesOf(mat)) if (!map.isRenderTargetTexture) textures.add(map)
      }
      const collectTree = (root: Object3D): void => {
        root.traverse((node) => {
          if (node instanceof Mesh || node instanceof Points || node instanceof Sprite) {
            const geometry: unknown = node.geometry
            if (geometry instanceof BufferGeometry) geometries.add(geometry)
            const mat: unknown = node.material
            if (Array.isArray(mat)) {
              for (const item of mat) if (item instanceof Material) collectMaterial(item)
            } else if (mat instanceof Material) {
              collectMaterial(mat)
            }
          }
        })
      }
      collectTree(scene)
      if (scene.background instanceof Texture) textures.add(scene.background)
      for (const storey of storeys) {
        collectTree(storey.place.world)
        textures.add(storey.place.env)
        if (storey.place.sky) textures.add(storey.place.sky)
      }
      for (const model of assets.models.values()) {
        collectTree(model.scene)
        if (model.dread) textures.add(model.dread)
      }
      for (const geometry of geometries) geometry.dispose()
      for (const material of materials) material.dispose()
      for (const texture of textures) texture.dispose()
      shadows.dispose()
      optics.dispose()
    },
    feet: () => front.actors.feet(),
    sideAt({ clientX, clientY }) {
      const box = canvas.getBoundingClientRect()
      const across = (clientX - box.left) / box.width
      const down = (clientY - box.top) / box.height
      return cabin.panel.sideAt(camera, across * 2 - 1, 1 - down * 2)
    },
    hover: (side) => cabin.panel.hover(side),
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
      if (layer === 'mirror') mirrorOn = v
      if (layer === 'live') live = v
      if (layer === 'smooth') lens.smooth = on
      if (layer === 'contact') lens.contact = v
      if (layer === 'grain') lens.grain = GRAIN * v
    },
    handle(event, world) {
      switch (event.type) {
        case 'start':
          cabin.glass.wipe()
          break
        case 'push':
          cabin.panel.push(event.side)
          break
        case 'arrive': {
          land()
          if (here.index !== world.index || here.dawn) {
            here.group.visible = false
            const next = halls.includes(here) ? here : halls[0]
            next.settle(world.index, event.stop, world.stops.length)
            occupy(next)
          }
          here.since = 0
          director.jolt(0.2)
          const { mood } = event.stop
          if (mood === 'blackout' || mood === 'dark' || world.index === world.stops.length - 1)
            nextStorm = Math.min(nextStorm, light.time.value + 1.1)
          break
        }
        case 'step': {
          const v = event.visitor
          front.actors.footfall(v, spot)
          const strength = v.gait === 'run' ? 1.5 : 1
          if (here.floor.splash(spot.x, spot.z, strength) && (v.gait === 'run' || v.z > -5))
            here.air.burst(spot.x, spot.z, strength)
          break
        }
        case 'reveal':
          stutter = 0.45
          if (here.mood === 'blackout' && light.time.value - storm > 0.5) strike(1, 3)
          break
        case 'shut':
          director.jolt(0.5)
          rattle = Math.max(rattle, 0.6)
          break
        case 'snap':
          stutter = 0.3
          director.jolt(0.8)
          director.kick(-7)
          break
        case 'heave':
          director.jolt(0.6 + event.strength * 0.8)
          director.kick(-1.5 - event.strength * 2)
          rattle = 0.8 + event.strength * 0.5
          break
        case 'slam':
          director.jolt(1.5)
          director.kick(5)
          rattle = 1.6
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
          depart(world)
          break
        case 'halt':
          director.jolt(1.4)
          rattle = 1.2
          break
        case 'thud':
          director.jolt(event.close ? 1 : 0.7)
          rattle = event.close ? 0.9 : 0.5
          break
        case 'drop':
          strike(0.75, 12)
          break
        case 'resume':
          director.jolt(0.45)
          rattle = Math.max(rattle, 0.4)
          break
        case 'caught':
          director.jolt(1.5)
          break
        case 'ground':
          land()
          director.jolt(0.2)
          break
        default:
          break
      }
    },
    draw(world, blend, dt, draw = true) {
      light.time.value += dt
      const t = light.time.value
      const phase = world.phase
      const out = phase === 'exiting' || phase === 'escaped'
      const moving = phase === 'travel'
      if (moving && (!below || below.index !== world.index)) depart(world)
      if (!moving && below) land()

      const clock = world.clock - (1 - blend) * STEP
      const since = sinceSnag(world, clock)
      const share = travelShare(world, clock)
      const fallen = glide(share)
      if (below) {
        const at = levelsAt(share, below.build.pitch)
        here.raise(at.above, true)
        below.raise(at.below, true)
      }

      curtain = phase === 'title' ? 1.6 : Math.max(0, curtain - dt * 2.4)
      const door = Math.max(Math.min(1, curtain), mix(world.lastDoor, world.door, blend))
      light.door.value = door * door * (3 - 2 * door)

      const lead = world.visitors.find((v) => v.state === 'walking')
      const wake = phase === 'title' || out || (lead ? lead.age > 0.6 || lead.z > -6.5 : here.since > 1.6)
      if ((phase === 'open' || phase === 'opening' || phase === 'title' || out) && wake)
        here.power = Math.min(1, here.power + dt * (phase === 'title' ? 1 : 2.2))
      stutter = Math.max(0, stutter - dt)
      hush = approach(hush, phase === 'title' ? 0.35 : 1, 2, dt)
      glowState.t = t
      glowState.dt = dt
      glowState.title = phase === 'title'
      glowState.stutter = stutter
      glowState.hush = hush
      glowState.base = out && !here.dawn ? 3 : 1
      here.glow(glowState)
      if (below) {
        glowState.stutter = 0
        below.glow(glowState)
      }

      const blackout = here.mood === 'blackout' && !out
      if (t > nextStorm) {
        if (out || here.dawn || below?.dawn) nextStorm = t + 8
        else if (blackout) strike(0.8 + Math.random() * 0.2, 2.2 + Math.random() * 1.5)
        else strike(0.3 + Math.random() * 0.7, 8 + Math.random() * 10)
      }
      const bolt = lightning(t - storm) * (blackout ? 1.8 : 0.9 + stormNear * 0.5)
      const own = here.finish.light
      own.flash.value = out || here.dawn ? 0 : bolt
      if (below) below.finish.light.flash.value = below.dawn ? 0 : bolt

      const caught = phase === 'caught' || phase === 'dead'
      let cabinLevel = below ? mix(here.look.cabin, below.look.cabin, fallen) : here.look.cabin
      if (moving) cabinLevel *= 1 - travelSpeed(world, clock) * (0.08 + 0.05 * Math.sin(t * 9))
      if (since >= 0) cabinLevel *= snagLight(since)
      else if (rattle > 0.7) cabinLevel *= hash(t * 9) > 0.4 ? 1 : 0.6
      if (caught) cabinLevel = world.clock < 0.1 ? 0.04 : hash(t * 9) > 0.35 ? 1.2 : 0.5
      light.cabinGain.value = cabinLevel
      const beam = blackout ? 1.5 : 0.6 * (0.3 + 0.7 * here.power)
      own.beam.value = live * (caught ? 0 : out ? 0.3 : beam)
      if (below) below.finish.light.beam.value = 0

      const threat = world.visitors.some((v) => v.state === 'walking' && isMonster(v) && v.shown > 0)
      const scared = threat || stuck(since) || straining(world.visitors) >= 0
      dread = approach(dread, caught ? 1 : scared ? 0.55 : 0, scared || caught ? 6 : 2, dt)
      rattle = rattle < 0.01 ? 0 : approach(rattle, 0, 2.2, dt)
      ready = approach(ready, phase === 'open' || phase === 'opening' ? 1 : 0, 8, dt)

      here.drips(t, (x, z) => {
        if (door > 0.5) dripListener(x, z)
      })

      const seen = blackout ? Math.min(1, 0.55 + own.flash.value) : 1
      const { exit } = here.place.info
      const { actors } = front
      follow(front, here)
      follow(back, below ?? here)
      here.doors.swing(world.visitors, dt)
      actors.place({
        world,
        blend,
        dt,
        camera,
        exit,
        visitors: world.visitors,
        lit: Math.min(1, here.power * 1.5) * seen,
      })
      back.actors.place({ world, blend, dt, camera, exit, visitors: world.coming, lit: 0 })
      allContacts.length = 0
      for (const contact of actors.contacts) allContacts.push(contact)
      for (const contact of back.actors.contacts) allContacts.push(contact)
      const struck = cabin.glass.touch(allContacts, moving)
      if (struck) {
        director.jolt(1)
        rattle = Math.max(rattle, 1.1)
        if (struck.left && world.barred % 2 === 0) cabin.glass.crack(Math.sign(struck.x), struck.x, struck.y)
      }
      const mouth = actors.mouth ?? back.actors.mouth
      if (mouth) cabin.glass.breathe(Math.sign(mouth.x), mouth.x, mouth.y, 0.55 + 0.35 * Math.sin(t * 5))
      cabin.glass.update(dt, cabinLevel)
      syncCasters(front)
      if (below) syncCasters(back)

      const leaving = phase === 'escaped' || (phase === 'exiting' && world.clock > STEP_OUT)
      if (leaving !== outside) {
        outside = leaving
        director.snap()
      }
      director.update(world, actors.lead, dread, t, dt)
      fit()

      const subject = actors.lead
      if (out) {
        keyGoal.set(0.8, 3.2, exit - 1)
        shadows.aim.set(0, 0, -3.5)
      } else if (subject) {
        keyGoal.set(subject.x * 0.4 + 0.95, 2.6, Math.min(-0.3, subject.z + 0.95))
        shadows.aim.set(subject.x, 0, subject.z - 0.3)
      }
      if (own.key.value < 0.02) own.keyAt.value.copy(keyGoal)
      else own.keyAt.value.lerp(keyGoal, 1 - Math.exp(-8 * dt))
      const keyWanted = caught ? 0 : out ? live * 0.8 : subject ? live * here.power * (blackout ? 0.35 : 1) : 0
      own.key.value = approach(own.key.value, keyWanted, 6, dt)
      if (own.key.value < 0.005) own.key.value = 0
      front.light.copy(own)
      shadows.active = live > 0 && actors.count > 0

      if (below) {
        below.shaft.shine(below.finish.probe, here.finish.probe, live, true)
        here.shaft.shine(here.finish.probe, here.finish.probe, live, false)
      }

      const holder = below && !mirrorsAbove(own.rise.value, camera.position.y) ? below : here
      for (const storey of storeys) storey.floor.mirrorOn.value = storey === holder ? mirrorOn : 0
      shell.floor.mirrorOn.value = mirrorOn * (below ? 1 - smooth(0, 0.3, Math.abs(holder.finish.light.rise.value)) : 1)
      light.copy(own)
      light.casters.value.forEach((c, i) => c.copy(front.light.casters.value[i]))

      cabin.set(door, rattle, t)
      const stop = currentStop(world)
      cabin.panel.update({
        floor: phase === 'title' ? NO_FLOOR : moving ? targetFloor(world) : Math.round(world.floor),
        ready,
        lamp: lampLevel(world.panel),
        swapped: world.panel.swapped,
        cabin: cabinLevel,
        dt,
      })
      cabin.panel.show(
        moving ? targetFloor(world) + 1 - fallen : world.floor,
        moving,
        world.saved.length,
        world.total,
        caught || (stop?.mood === 'alarm' && phase === 'open'),
      )
      surfaces.update()

      const gone = phase === 'caught' && world.clock > BLACKOUT_AT
      if (gone) fade = 0
      else fade = approach(fade, phase === 'dead' ? 0.25 : 1, phase === 'dead' ? 4 : 2, dt)
      dawn = approach(dawn, out ? 1 : below?.dawn ? fallen * 0.5 : 0, 1.5, dt)
      const cut = phase === 'exiting' ? 1 - 0.9 * (1 - smooth(0, 0.3, Math.abs(world.clock - STEP_OUT))) : 1
      const exposure = here.place.info.exposure
      lens.exposure = below ? mix(exposure, below.place.info.exposure, fallen) : exposure
      const ahead = since > SNAG.crawl && stuck(since) ? 1.8 : 6
      lens.focus = approach(
        lens.focus,
        moving ? ahead : door < 0.3 ? 1.8 : out ? 8 : Math.max(3, actors.nearest),
        4,
        dt,
      )
      lens.dread = dread
      lens.fade = fade * cut
      lens.hurt = phase === 'caught' ? Math.min(1, 0.4 + world.clock) : approach(lens.hurt, 0, 3, dt)
      lens.dawn = dawn
      lens.bloom = mix(0.45, 0.6, dawn)
      lens.pull = approach(lens.pull, mix(door < 0.3 ? 0.6 : 0.75, 0.45, dawn), 3, dt)
      camera.updateMatrixWorld()
      spot.set(0, 1.5 + own.rise.value, here.place.info.exit).project(camera)
      lens.source.set(spot.x * 0.5 + 0.5, spot.y * 0.5 + 0.5)
      lens.beyond = Math.max(2, camera.position.z - here.place.info.exit - (here.dawn ? 3 : 5))
      lens.rays = light.door.value * (here.dawn ? 0.35 : 0.4 * (1 - own.gloom.value) + own.flash.value * 0.6)
      spot.set(subject?.x ?? 0, 1.2, subject?.z ?? -5).project(camera)
      lens.centre.x = approach(lens.centre.x, mix(0.5, spot.x * 0.5 + 0.5, 0.6), 2, dt)
      lens.centre.y = approach(lens.centre.y, mix(0.52, spot.y * 0.5 + 0.5, 0.5), 2, dt)
      if (draw) paint(holder)
    },
  }
}
