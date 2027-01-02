import { createReporter, type Arcade } from './arcade.ts'
import { createSound, type Knocks } from './audio.ts'
import { arrange, catchUp, finish, seek, type Director } from './debug.ts'
import { createButton, type Press } from './input.ts'
import { createClock } from './loop.ts'
import { isPhone } from './phone.ts'
import { pilot } from './sim/pilot.ts'
import { score } from './sim/score.ts'
import { closeSide } from './sim/panel.ts'
import type { Cast, Side, SimEvent, World } from './sim/types.ts'
import { createWorld, retry, STEP, step } from './sim/world.ts'
import { record } from './tape.ts'
import { createHud, find } from './view/hud.ts'
import type { Report } from './view/optics.ts'
import { BODIES, GAITS } from './view/people.ts'
import { createStage, type Layer } from './view/stage.ts'

interface Hook extends Director {
  world(): World
  report(): Report
  toggle(layer: Layer, on: boolean): void
  press(press?: Press): void
  grab(seconds: number, type?: string): string
  strike(): void
  feet(): number[]
  listen(seconds: number): Promise<void>
  heard(): Promise<string>
}

declare global {
  interface Window {
    floodline?: Hook
    OWA?: Arcade
  }
}

const params = new URLSearchParams(location.search)
const hud = createHud()
const beat = (cast: Cast): ReturnType<Knocks> => BODIES[cast].clips.knock
const sound = createSound(params.has('mute'), beat)
const button = createButton()
const clock = createClock()
const canvas = find('#game', HTMLCanvasElement)
let seed = Number(params.get('seed')) || Math.floor(Math.random() * 1e9)
let world = createWorld(seed, GAITS)
if (params.has('clean')) document.body.classList.add('clean')

hud.setMuted(sound.muted())
hud.mute.addEventListener('click', () => {
  sound.setMuted(!sound.muted())
  hud.setMuted(sound.muted())
  hud.mute.blur()
})

function padDown(): Side | null {
  try {
    const held = (index: number): boolean =>
      navigator.getGamepads().some((pad) => pad?.buttons[index]?.pressed === true)
    return held(0) ? 'right' : held(2) ? 'left' : null
  } catch {
    return null
  }
}

async function boot(): Promise<void> {
  const stage = await createStage(canvas, (share) => hud.loading(share), params.has('sprites'))
  let tape: Awaited<ReturnType<typeof record>> | null = null
  stage.onDrip((x, z) => (tape?.sound ?? sound).drip(x, z))
  stage.onStorm((near) => (tape?.sound ?? sound).thunder(near))
  let held = false
  let stepped = false
  let paused = false
  let ready = false
  let suspended = false
  let lost = false
  let disposed = false
  let rafId: number | null = null
  let auto = params.has('autoplay')
  const report = createReporter(() => (auto || params.has('debug') ? undefined : window.OWA))
  const pause = (on: boolean): void => {
    paused = on
    button.clear()
    clock.reset()
    hud.setPaused(on)
    sound.hold(on)
  }
  const running = (): boolean => !['title', 'dead', 'escaped', 'caught'].includes(world.phase)
  const stopLoop = (): void => {
    if (rafId === null) return
    cancelAnimationFrame(rafId)
    rafId = null
  }
  const suspend = (): void => {
    suspended = true
    stopLoop()
    if (running() && !paused) pause(true)
    else sound.hold(true)
  }

  const emit = (events: SimEvent[]): void => {
    for (const event of events) {
      if (event.type === 'leave') report(score(world), false)
      if (event.type === 'dead' || event.type === 'escaped') report(score(world), true)
      stage.handle(event, world)
      hud.handle(event, world)
      sound.handle(event, world)
      tape?.sound.handle(event, world)
    }
  }
  const fresh = (): void => {
    world = createWorld(++seed, GAITS)
    emit(step(world, true))
  }
  const tick = (): void => {
    const waiting = !ready && world.phase === 'title'
    const press = waiting ? null : (button.consume() ?? (auto && pilot(world, 0.9) ? 'close' : null))
    if (press && world.phase === 'dead' && world.clock > 1) {
      retry(world)
      emit([{ type: 'leave' }])
    } else if (press && world.phase === 'escaped' && world.clock > 2) fresh()
    else emit(step(world, press !== null, press === 'close' || !press ? closeSide(world) : press))
  }
  const run = (seconds: number): void => {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      tick()
      stage.draw(world, 1, STEP, false)
    }
  }
  const jump = (): void => {
    emit([{ type: 'leave' }])
    run(0.1)
  }

  hud.go.addEventListener('click', () => {
    if (!ready) return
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
  hud.resume.addEventListener('click', () => {
    sound.unlock()
    pause(false)
  })
  const reach = (event: PointerEvent, side: () => Side): void => {
    event.preventDefault()
    window.focus()
    sound.unlock()
    if (running() && !paused) button.tap(side())
  }
  canvas.addEventListener('pointerdown', (event) => reach(event, () => stage.sideAt(event) ?? 'right'))
  canvas.addEventListener('pointermove', (event) => {
    const side = event.pointerType === 'mouse' ? stage.sideAt(event) : null
    stage.hover(side)
    canvas.style.cursor = side ? 'pointer' : ''
  })
  canvas.addEventListener('pointerleave', () => stage.hover(null))
  for (const side of ['left', 'right'] as const) {
    const door = hud.doors[side]
    door.addEventListener('pointerdown', (event) => reach(event, () => side))
    door.addEventListener('keydown', (event) => {
      if ((event.code !== 'Enter' && event.code !== 'Space') || !running()) return
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat && !paused) button.tap(side)
    })
  }
  window.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (event.code === 'KeyM' && !event.repeat) hud.mute.click()
    if ((event.code === 'KeyP' || event.code === 'Escape') && !event.repeat && (paused || running())) {
      pause(!paused)
      return
    }
    if (paused || (!ready && world.phase === 'title')) return
    if (button.press(event.code, event.repeat)) {
      event.preventDefault()
      sound.unlock()
    }
  })
  window.addEventListener('blur', () => button.clear())
  window.addEventListener('resize', () => stage.resize())

  let last = performance.now()
  const frame = (now: number): void => {
    rafId = null
    if (suspended || lost || disposed) return
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000))
    last = now
    rafId = requestAnimationFrame(frame)
    if (held && stepped) return
    if (!paused && ready) button.pad(padDown())
    const still = held || paused
    const blend = still ? 1 : clock.advance(dt, tick)
    hud.update(world)
    sound.update(world)
    stage.draw(world, blend, still ? 0 : dt)
  }
  const startLoop = (): void => {
    if (rafId !== null || suspended || lost || disposed) return
    last = performance.now()
    clock.reset()
    rafId = requestAnimationFrame(frame)
  }
  const resume = (): void => {
    suspended = false
    if (!paused) sound.hold(false)
    startLoop()
  }

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault()
    lost = true
    stopLoop()
    if (running() && !paused) pause(true)
    else sound.hold(true)
  })
  canvas.addEventListener('webglcontextrestored', () => {
    if (isPhone()) {
      location.reload()
      return
    }
    lost = false
    stage.resize()
    if (!paused && !suspended) sound.hold(false)
    startLoop()
  })
  document.addEventListener('visibilitychange', () => {
    clock.reset()
    if (auto || params.has('debug')) return
    if (document.hidden) suspend()
    else if (suspended) resume()
  })
  window.addEventListener('pagehide', (event) => {
    if (event.persisted) suspend()
    else {
      disposed = true
      stopLoop()
      sound.close()
      stage.dispose()
    }
  })
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && !disposed) resume()
  })

  const castReady = stage.ready.then(() => {
    ready = true
    hud.ready()
  })
  castReady.catch((error: unknown) => {
    console.error(error)
    hud.fail(error instanceof Error ? error.message : String(error))
  })

  if (params.has('debug'))
    window.floodline = {
      world: () => world,
      report: () => stage.report(),
      toggle: (layer, on) => stage.toggle(layer, on),
      press: (press) => button.tap(press),
      hold(on) {
        held = on
        stepped = false
      },
      advance: run,
      frame(seconds) {
        held = stepped = true
        const steps = Math.max(1, Math.round(seconds / STEP))
        for (let i = 0; i < steps; i++) {
          tick()
          stage.draw(world, 1, STEP, i === steps - 1)
          tape?.roll(STEP)
        }
        tape?.sound.update(world)
        hud.update(world)
      },
      grab(seconds, type = 'image/png') {
        window.floodline?.frame(seconds)
        return canvas.toDataURL(type, 0.95)
      },
      angle: (angle) => stage.direct(angle),
      strike: () => stage.strike(),
      feet: () => stage.feet(),
      async listen(seconds) {
        tape = await record(seconds, beat)
      },
      async heard() {
        const done = tape
        tape = null
        return done ? done.cut() : ''
      },
      auto(on) {
        auto = on
      },
      async loaded() {
        await stage.hurry()
        await castReady
      },
      skip(index, played) {
        if (played) catchUp(world, index)
        seek(world, index)
        jump()
      },
      finish(saved) {
        finish(world, saved)
        jump()
      },
      stage(staging) {
        arrange(world, staging)
        jump()
        for (let i = 0; i < 1500 && !staging.closed; i++) {
          tick()
          stage.draw(world, 1, STEP, false)
          if (world.visitors.some((v) => v.state !== 'waiting' && v.z >= staging.z)) break
        }
      },
    }

  startLoop()
}

boot().catch((error: unknown) => {
  console.error(error)
  hud.fail(error instanceof Error ? error.message : String(error))
})
