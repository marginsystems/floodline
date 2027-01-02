import { Group } from 'three'
import { approach, hash, mix, smooth } from '../math.ts'
import type { Mood, Stop } from '../sim/types.ts'
import { createAir, FALL_TIME } from './air.ts'
import { createDoors, type Doors } from './rooms.ts'
import type { Place } from './assets.ts'
import { createFloor } from './floor.ts'
import { lift } from './light.ts'
import { HALL, LOBBY, type Build } from './levels.ts'
import { LOOKS } from './moods.ts'
import type { Mirrors } from './optics.ts'
import { isWet, LOBBY_POOLS, MOST_POOLS, puddleFor, TITLE_POOLS, type Pool } from './puddles.ts'
import { createShaft, type Stock } from './shaft.ts'
import type { Finish, Surfaces } from './surface.ts'

type Temper = Mood | 'dawn'

interface Glow {
  t: number
  dt: number
  title: boolean
  stutter: number
  hush: number
  base: number
}

export interface Storey {
  place: Place
  build: Build
  finish: Finish
  group: Group
  floor: ReturnType<typeof createFloor>
  air: ReturnType<typeof createAir>
  shaft: ReturnType<typeof createShaft>
  doors: Doors
  look: (typeof LOOKS)[Temper]
  mood: Temper
  index: number
  power: number
  since: number
  readonly dawn: boolean
  settle(index: number, stop: Stop | null, stops: number): void
  raise(rise: number, moving: boolean): void
  glow(now: Glow): void
  drips(t: number, heard: (x: number, z: number) => void): void
}

const flicker = (t: number, rate: number): number => (hash(t * rate) > 0.45 ? 1 : 0.1)

export function createStorey(place: Place, surfaces: Surfaces, mirrors: Mirrors, stock: Stock): Storey {
  const dawn = place.sky !== null
  const finish = surfaces.finish(place)
  const { light } = finish
  const floor = createFloor(
    place,
    light,
    surfaces.bakedOn,
    mirrors,
    dawn ? LOBBY_POOLS : TITLE_POOLS,
    dawn ? 0.9 : 0,
    dawn ? LOBBY_POOLS.length : MOST_POOLS,
  )
  const air = createAir(light, place.info)
  const build = dawn ? LOBBY : HALL
  const shaft = createShaft(build, light, stock)
  const { plates, outside, left, right } = surfaces.dress(place, finish, ['plates', 'outside', 'left', 'right'])
  const doors = createDoors(left, right)
  const group = new Group()
  group.add(outside, plates, doors.group, floor.mesh, air.group, shaft.group)
  const landed = air.drips.map(() => 0)

  const pour = (pools: readonly Pool[]): void => {
    floor.fill(pools)
    air.dripOver((x, z) => isWet(x, z, pools))
  }
  const dress = (mood: Temper): void => {
    const look = LOOKS[mood]
    storey.mood = mood
    storey.look = look
    finish.wallTint.setRGB(...look.wall)
    light.hallTint.value.setRGB(...look.tint)
    light.baseTint.value.setRGB(...look.back)
    light.fogColor.value.setRGB(...look.fogColor)
    light.fog.value = look.fog
  }

  const storey: Storey = {
    place,
    build,
    finish,
    group,
    floor,
    air,
    shaft,
    doors,
    look: LOOKS.calm,
    mood: 'calm',
    index: -1,
    power: 0,
    since: 0,
    dawn,
    settle(index, stop, stops) {
      storey.index = index
      storey.power = 0
      doors.shut()
      storey.since = 0
      light.key.value = 0
      light.gloom.value = dawn || index >= stops ? 0 : 1
      if (dawn) {
        dress('dawn')
        finish.damp.value = 0.15
        storey.power = 1
      } else if (stop) {
        dress(stop.mood)
        finish.decor.settle(index, stops)
        floor.shift.value = index * 3.7
        pour(stop.puddle ? puddleFor(index) : [])
        finish.damp.value = (stop.puddle ? 0.5 : 0.2) + (index / stops) * 0.3
      } else {
        dress('calm')
        finish.decor.strip()
        floor.shift.value = 0
        pour(TITLE_POOLS)
        finish.damp.value = 0.6
        storey.power = 1
        if (index >= stops) light.hallTint.value.setRGB(1.4, 1.1, 0.8)
      }
      light.baseGain.value = storey.look.base
    },
    raise(rise, moving) {
      group.position.y = rise
      lift(light, rise)
      shaft.group.visible = moving
      plates.visible = !moving
    },
    glow({ t, dt, title, stutter, hush, base }) {
      const { power, look, mood } = storey
      storey.since += dt
      let level = power
      if (title) level = smooth(0, 1, power)
      else if (power > 0 && power < 1) level = power * flicker(t, 22)
      if (stutter > 0) level *= flicker(t, 30)
      if (!title) level = mix(look.idle, 1, level)
      const sputter = !dawn && !title && hash(t * 0.5, 4) > 0.85 ? flicker(t, 14) * 0.6 + 0.4 : 1
      const pulse = mood === 'alarm' ? 0.7 + 0.3 * Math.sin(t * 6) : 1
      const [a, b, c, d] = look.lamps
      light.lamps.value.set(a * level * pulse, b * level * pulse, c * level * pulse * sputter * hush, d * level * hush)
      light.baseGain.value = approach(light.baseGain.value, look.base * base, 3, dt)
    },
    drips(t, heard) {
      air.drips.forEach((drip, i) => {
        const cycle = Math.floor(t * drip.rate + drip.phase - FALL_TIME * drip.rate)
        if (cycle === landed[i]) return
        landed[i] = cycle
        if (floor.splash(drip.x, drip.z, 0.6)) heard(drip.x, drip.z)
      })
    },
  }
  if (dawn) storey.settle(0, null, 1)
  else {
    dress('calm')
    light.gloom.value = 1
    pour(TITLE_POOLS)
  }
  return storey
}
