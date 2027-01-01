import { createReporter, type Arcade } from './arcade.ts'
import { createSound } from './audio.ts'
import { arrange, autopilot, seek, type Director } from './debug.ts'
import { createButton } from './input.ts'
import { createClock } from './loop.ts'
import type { SimEvent, World } from './sim/types.ts'
import { createWorld, retry, score, STEP, step } from './sim/world.ts'
import { createHud, find } from './view/hud.ts'
import type { Report } from './view/optics.ts'
import { createStage, type Layer } from './view/stage.ts'

interface Hook extends Director {
  world(): World
  report(): Report
  toggle(layer: Layer, on: boolean): void
  press(): void
}

declare global {
  interface Window {
    floodline?: Hook
    OWA?: Arcade
  }
}

const params = new URLSearchParams(location.search)
const hud = createHud()
const sound = createSound(params.has('mute'))
const button = createButton()
const clock = createClock()
const canvas = find('#game', HTMLCanvasElement)
let seed = Number(params.get('seed')) || Math.floor(Math.random() * 1e9)
let world = createWorld(seed)

hud.setMuted(sound.muted())
hud.mute.addEventListener('click', () => {
  sound.setMuted(!sound.muted())
  hud.setMuted(sound.muted())
  hud.mute.blur()
})

function padDown(): boolean {
  try {
    return navigator.getGamepads().some((pad) => pad?.buttons[0]?.pressed === true)
  } catch {
    return false
  }
}

async function boot(): Promise<void> {
  const stage = await createStage(canvas, (share) => hud.loading(share))
  stage.onDrip((x, z) => sound.drip(x, z))
  let held = false
  let paused = false
  const auto = params.has('autoplay')
  const report = createReporter(() => (auto || params.has('debug') ? undefined : window.OWA))
  const pause = (on: boolean): void => {
    paused = on
    button.clear()
    clock.reset()
    hud.setPaused(on)
    sound.hold(on)
  }
  const running = (): boolean => !['title', 'dead', 'escaped', 'caught'].includes(world.phase)

  const emit = (events: SimEvent[]): void => {
    for (const event of events) {
      if (event.type === 'leave') report(score(world), false)
      if (event.type === 'dead' || event.type === 'escaped') report(score(world), true)
      stage.handle(event, world)
      hud.handle(event, world)
      sound.handle(event, world)
    }
  }
  const fresh = (): void => {
    world = createWorld(++seed)
    emit(step(world, true))
  }
  const tick = (): void => {
    const press = button.consume() || (auto && autopilot(world))
    if (press && world.phase === 'dead' && world.clock > 1) {
      retry(world)
      emit([{ type: 'leave' }])
    } else if (press && world.phase === 'escaped' && world.clock > 2) fresh()
    else emit(step(world, press))
  }
  const run = (seconds: number): void => {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      tick()
      stage.draw(world, 1, STEP, false)
    }
  }

  hud.go.addEventListener('click', () => {
    sound.unlock()
    button.tap()
    hud.go.blur()
  })
  hud.again.addEventListener('click', () => {
    sound.unlock()
    fresh()
  })
  hud.again.addEventListener('keydown', (event) => {
    if (event.code === 'Enter' || event.code === 'Space') event.stopPropagation()
  })
  hud.resume.addEventListener('click', () => pause(false))
  for (const target of [canvas, hud.close])
    target.addEventListener('pointerdown', (event) => {
      event.preventDefault()
      window.focus()
      sound.unlock()
      if (world.phase === 'open') button.tap()
    })
  window.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (event.code === 'KeyM' && !event.repeat) hud.mute.click()
    if ((event.code === 'KeyP' || event.code === 'Escape') && !event.repeat && (paused || running())) {
      pause(!paused)
      return
    }
    if (paused) return
    if (button.press(event.code, event.repeat)) {
      event.preventDefault()
      sound.unlock()
    }
  })
  window.addEventListener('blur', () => button.clear())
  window.addEventListener('resize', () => stage.resize())
  document.addEventListener('visibilitychange', () => {
    clock.reset()
    if (document.hidden && running() && !auto && !params.has('debug')) pause(true)
  })

  let last = performance.now()
  const frame = (now: number): void => {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000))
    last = now
    const still = held || paused
    if (!paused) button.pad(padDown())
    const blend = still ? 1 : clock.advance(dt, tick)
    hud.update(world)
    sound.update(world)
    stage.draw(world, blend, still ? 0 : dt)
    requestAnimationFrame(frame)
  }

  if (params.has('debug'))
    window.floodline = {
      world: () => world,
      report: () => stage.report(),
      toggle: (layer, on) => stage.toggle(layer, on),
      press: () => button.tap(),
      hold(on) {
        held = on
      },
      advance: run,
      skip(index) {
        seek(world, index)
        emit([{ type: 'leave' }])
      },
      stage(tell, z, cast) {
        arrange(world, tell, cast)
        emit([{ type: 'leave' }])
        for (let i = 0; i < 1200; i++) {
          tick()
          stage.draw(world, 1, STEP, false)
          if (world.visitors.some((v) => v.z >= z)) break
        }
      },
    }

  hud.ready()
  requestAnimationFrame(frame)
}

boot().catch((error: unknown) => {
  console.error(error)
  hud.fail(error instanceof Error ? error.message : String(error))
})
