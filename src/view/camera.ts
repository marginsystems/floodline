import { PerspectiveCamera, Vector3 } from 'three'
import { approach, hash, mix, smooth, wobble } from '../math.ts'
import type { Angle } from '../debug.ts'
import { straining } from '../sim/assail.ts'
import { sinceSnag, SNAG, TRAVEL_TIME, travelSpeed } from '../sim/descent.ts'
import type { World } from '../sim/types.ts'
import { STEP_OUT } from './levels.ts'
import { lookUp, stuck } from './snag.ts'

interface Shot {
  x: number
  y: number
  z: number
  aimX: number
  aimY: number
  fov: number
}

interface Director {
  camera: PerspectiveCamera
  frame(aspect: number): void
  cut(index: number): void
  snap(): void
  jolt(amount: number): void
  kick(degrees: number): void
  direct(angle: Angle | null): void
  update(world: World, lead: Vector3 | null, dread: number, time: number, dt: number): void
}

const HOME: Shot = { x: 0.16, y: 1.32, z: 1.5, aimX: 0.14, aimY: 1.08, fov: 55 }
const SURGE = 0.04 * TRAVEL_TIME
const KEYS = ['x', 'y', 'z', 'aimX', 'aimY', 'fov'] as const

export function createDirector(): Director {
  const camera = new PerspectiveCamera(56, 1, 0.08, 60)
  const now: Shot = { ...HOME }
  const goal: Shot = { ...HOME }
  const aim = new Vector3()
  let base = 56
  let narrow = false
  let lean = 0
  let lift = 0
  let shake = 0
  let bump = 0
  let heave = 0
  let kicked = 0
  let fresh = true
  let scripted: Angle | null = null
  let elapsed = 0
  const tracked = new Vector3()

  const settle = (rate: number, dt: number): void => {
    for (const key of KEYS) {
      const next = fresh ? goal[key] : approach(now[key], goal[key], rate, dt)
      const rest = key === 'fov' ? 0.02 : 0.0006
      now[key] = Math.abs(next - goal[key]) < rest ? goal[key] : next
    }
    fresh = false
  }

  return {
    camera,
    frame(aspect) {
      const needed = (2 * Math.atan(Math.tan((22 * Math.PI) / 180) / aspect) * 180) / Math.PI
      base = Math.min(74, Math.max(HOME.fov, needed))
      narrow = aspect < 1
      fresh = true
    },
    snap() {
      fresh = true
    },
    cut(index) {
      lean = index < 2 ? 0 : (hash(index, 3) - 0.5) * 0.24
      lift = index < 2 ? 0 : (hash(index, 8) - 0.5) * 0.16
    },
    direct(angle) {
      scripted = angle
      elapsed = 0
      fresh = true
    },
    jolt(amount) {
      shake = Math.max(shake, amount)
    },
    kick(degrees) {
      kicked = degrees
    },
    update(world, lead, dread, time, dt) {
      const { phase, clock } = world
      const prying = straining(world.visitors)
      kicked = Math.abs(kicked) < 0.02 ? 0 : approach(kicked, 0, 7, dt)
      if (scripted) {
        elapsed += dt
        const k = Math.min(1, elapsed / scripted.seconds)
        const e = mix(k, smooth(0, 1, k), 0.5)
        const [ax, ay, az] = scripted.from
        const [bx, by, bz] = scripted.to
        camera.position.set(mix(ax, bx, e), mix(ay, by, e), mix(az, bz, e))
        aim.set(...scripted.look)
        if (scripted.follow) {
          if (lead) {
            if (fresh) tracked.copy(lead)
            tracked.lerp(lead, 1 - Math.exp(-6 * dt))
          }
          aim.add(tracked)
          if (scripted.follow === 'ride') camera.position.add(tracked)
        }
        fresh = false
        camera.lookAt(aim)
        camera.fov = scripted.fov
        camera.updateProjectionMatrix()
        return
      }
      const homeX = narrow ? 0 : HOME.x
      Object.assign(goal, HOME, {
        x: homeX + lean * (narrow ? 0.4 : 1),
        y: HOME.y + lift,
        aimX: homeX - lean * 0.6,
        aimY: narrow ? 0.8 : HOME.aimY,
        fov: base,
      })
      let rate = 1.2

      if (phase === 'title') {
        goal.x = narrow ? 0 : 0.3
        goal.y = 1.1
        goal.z = narrow ? 1.2 : 0.2
        goal.aimX = narrow ? 0 : -1.7
        goal.aimY = narrow ? 0.1 : 1.25
        goal.fov = base + 6
      } else if (phase === 'travel') {
        goal.z = HOME.z + 0.15
        goal.fov = base + 2
        rate = world.index === 0 ? 4 : 2
        const since = sinceSnag(world)
        if (stuck(since)) {
          const seen = since >= SNAG.drop
          goal.aimX += seen ? 0.5 : 0
          goal.aimY += seen ? 0.25 : lookUp(since) * 0.9
          goal.fov -= seen ? 7 : 0
          rate = seen ? 9 : 4
        }
      } else if (phase === 'opening' || phase === 'open') {
        const tense = dread > 0.05 ? dread : 0
        goal.z = HOME.z - tense * 0.4
        goal.fov = base + tense * 2
        if (lead && tense) goal.aimX += lead.x * 0.3
        rate = tense ? 2.5 : 2.6
      } else if (phase === 'closing' || phase === 'shut') {
        goal.z = HOME.z + 0.2
        goal.fov = base + 3
        rate = 4
      } else if (phase === 'caught' || phase === 'dead') {
        goal.z = HOME.z + 0.3
        goal.fov = base + 8
        goal.aimX = goal.x
        goal.aimY = goal.y - 0.4
        rate = 8
      } else if (phase === 'exiting' && clock > STEP_OUT) {
        const out = smooth(0, 12, clock)
        goal.x = narrow ? -0.5 : -1.3
        goal.y = 1.75
        goal.z = mix(-0.4, -0.9, out)
        goal.aimX = narrow ? 0.3 : 0.5
        goal.aimY = 1.05
        goal.fov = base + 3
        rate = 1.6
      } else if (phase === 'escaped') {
        goal.x = narrow ? 0 : 0.3
        goal.y = 1.45
        goal.z = -1.2
        goal.aimX = narrow ? 0 : -1.7
        goal.aimY = narrow ? 0.4 : 1.3
        goal.fov = base + 8
        rate = 1.3
      }
      if (prying >= 0) {
        const k = smooth(0, 1.6, prying)
        goal.x = mix(goal.x, 0.05, 0.7)
        goal.y = HOME.y + 0.06
        goal.z = HOME.z + 0.1 - k * 0.3
        goal.aimX = 0
        goal.aimY = HOME.aimY + 0.12
        goal.fov = base - 3 - k * 5
        rate = 3.5
      }
      settle(rate, dt)

      shake = shake < 0.01 ? 0 : approach(shake, 0, 5, dt)
      bump = approach(bump, travelSpeed(world), 6, dt)
      const surge = travelSpeed(world, clock + SURGE) - travelSpeed(world, clock - SURGE)
      heave = approach(heave, surge, 8, dt)
      if (surge === 0 && Math.abs(heave) < 0.005) heave = 0
      const jolt = shake * 0.014
      camera.position.set(
        now.x + wobble(time * 22, 1) * jolt,
        now.y + wobble(time * 22, 2) * jolt + Math.sin(time * 18) * 0.0025 * bump + heave * 0.06,
        now.z,
      )
      aim.set(now.aimX + wobble(time * 18, 4) * jolt * 2, now.aimY + wobble(time * 18, 5) * jolt * 2, -6)
      camera.lookAt(aim)
      if (phase === 'caught') camera.rotateZ(0.11 * smooth(0.1, 0.4, clock) + wobble(time * 14, 7) * 0.02)
      if (jolt > 0) camera.rotateZ(wobble(time * 16, 3) * jolt * 0.4)
      if (Math.abs(camera.fov - now.fov - kicked) > 1e-4) {
        camera.fov = now.fov + kicked
        camera.updateProjectionMatrix()
      }
    },
  }
}
