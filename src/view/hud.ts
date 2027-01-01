import { FIRST_FLOOR, GROUND_FLOOR, isMonster } from '../sim/route.ts'
import type { Person, Rescue, SimEvent, Tell, World } from '../sim/types.ts'
import { score } from '../sim/world.ts'

const LESSONS: Readonly<Record<Tell, string>> = {
  none: '',
  twist: 'It changed its shape on the way to you.',
  neck: 'Its head hung at an angle no neck allows.',
  stretch: 'It grew too tall and too thin as it came.',
  mirror: 'The water at its feet showed what it really was.',
  hollow: 'The water at its feet held no reflection.',
  eyes: 'Its eyes burned in the dark.',
  stalker: 'Something was chasing that resident. Shut the doors behind them.',
}

const NAMES: Readonly<Record<Person, string>> = {
  nurse: 'The nurse',
  clerk: 'The clerk',
  elder: 'The old man',
  guard: 'The guard',
  hoodie: 'The student',
  courier: 'The courier',
  lady: 'The tenant',
  worker: 'The builder',
}

export function find<T extends Element>(selector: string, type: new () => T): T {
  const element = document.querySelector(selector)
  if (!(element instanceof type)) throw Error(`The page has no ${selector}`)
  return element
}

interface Hud {
  go: HTMLButtonElement
  again: HTMLButtonElement
  close: HTMLButtonElement
  mute: HTMLButtonElement
  resume: HTMLButtonElement
  setPaused(on: boolean): void
  loading(share: number): void
  ready(): void
  fail(message: string): void
  handle(event: SimEvent, world: World): void
  update(world: World): void
  setMuted(muted: boolean): void
}

function make(tag: string, className: string, text = ''): HTMLElement {
  const element = document.createElement(tag)
  element.className = className
  element.textContent = text
  return element
}

const floorName = (floor: number): string => (Math.round(floor) <= GROUND_FLOOR ? 'G' : String(Math.round(floor)))

function face({ cast, floor }: Rescue, lost: boolean, order: number): HTMLElement {
  const tile = make('div', lost ? 'face lost' : 'face')
  tile.style.backgroundImage = `url(people/${cast}_face.webp)`
  tile.style.animationDelay = `${0.5 + order * 0.07}s`
  tile.title = `${NAMES[cast]}, floor ${floor}, ${lost ? 'left behind' : 'saved'}`
  tile.setAttribute('role', 'img')
  tile.setAttribute('aria-label', tile.title)
  tile.append(make('span', 'from', String(floor)))
  return tile
}

function count(label: string, value: number | string, kind: string, order: number): HTMLElement {
  const cell = make('div', `count ${kind}`)
  cell.style.animationDelay = `${0.2 + order * 0.12}s`
  const number = make('dd', 'value', String(value))
  cell.append(make('dt', 'label', label), number)
  if (typeof value === 'number' && value > 0) {
    const began = performance.now() + 200 + order * 120
    const span = 700
    const roll = (now: number): void => {
      const k = Math.min(1, Math.max(0, (now - began) / span))
      number.textContent = String(Math.round(value * (1 - (1 - k) ** 3)))
      if (k < 1 && number.isConnected) requestAnimationFrame(roll)
    }
    number.textContent = '0'
    requestAnimationFrame(roll)
  }
  return cell
}

function verdict(world: World): string {
  const n = world.saved.length
  if (n === world.total) return 'Every resident walked out into the morning. Nothing followed.'
  if (n === 0) return 'You rode down alone. The building is quiet now.'
  if (n >= world.total * 0.7) return 'Most of them made it to the street. You will remember the ones who did not.'
  return 'A few walked out with you. The rest are still upstairs.'
}

export function createHud(): Hud {
  const text = (id: string): HTMLElement => find(id, HTMLElement)
  const card = text('#card')
  const kicker = text('#kicker')
  const title = text('#title')
  const body = text('#body')
  const rules = text('#rules')
  const tally = text('#tally')
  const faces = text('#faces')
  const floor = text('#floor')
  const saved = text('#saved')
  const hint = text('#hint')
  const descent = text('#descent')
  const go = find('#go', HTMLButtonElement)
  const again = find('#again', HTMLButtonElement)
  const close = find('#close', HTMLButtonElement)
  const mute = find('#mute', HTMLButtonElement)
  const resume = find('#resume', HTMLButtonElement)
  const rungs = Array.from({ length: FIRST_FLOOR - GROUND_FLOOR + 1 }, (_, i) =>
    make('i', i === FIRST_FLOOR - GROUND_FLOOR ? 'rung ground' : 'rung'),
  )
  const car = make('b', 'car')
  descent.append(...rungs, car)
  let timer = 0
  let swap = 0
  let pending = ''
  let marked = ''

  const say = (line: string, seconds = 3.5, bad = false): void => {
    clearTimeout(timer)
    clearTimeout(swap)
    const show = (): void => {
      hint.textContent = line
      hint.classList.toggle('bad', bad)
      hint.classList.add('shown')
      timer = window.setTimeout(() => hint.classList.remove('shown'), seconds * 1000)
    }
    if (hint.classList.contains('shown')) {
      hint.classList.remove('shown')
      swap = window.setTimeout(show, 250)
    } else show()
  }
  const hush = (): void => {
    clearTimeout(timer)
    clearTimeout(swap)
    hint.classList.remove('shown')
  }
  const open = (lines: [string, string, string, string], world: World, dead: boolean): void => {
    ;[kicker.textContent, title.textContent, body.textContent, go.textContent] = lines
    rules.hidden = true
    again.hidden = !dead
    const aboard = dead
      ? world.saved.length - world.visitors.filter((v) => v.state === 'boarding' || v.state === 'aboard').length
      : world.saved.length
    const kept = world.saved.slice(0, aboard)
    const cells: [string, number | string, string][] = dead
      ? [
          ['Aboard', `${aboard}/${world.total}`, 'good'],
          ['Left behind', world.lost.length, 'bad'],
          ['Score', score(world), ''],
        ]
      : [
          ['Saved', `${aboard}/${world.total}`, 'good'],
          ['Left behind', world.lost.length, 'bad'],
          ['Kept out', world.barred, ''],
          ['Retries', world.retries, ''],
          ['Score', score(world), 'total'],
        ]
    tally.replaceChildren(...cells.map(([label, value, kind], i) => count(label, value, kind, i)))
    const all = [
      ...kept.map((rescue) => ({ rescue, lost: false })),
      ...world.lost.map((rescue) => ({ rescue, lost: true })),
    ].sort((a, b) => b.rescue.floor - a.rescue.floor)
    faces.replaceChildren(...all.map(({ rescue, lost }, i) => face(rescue, lost, i)))
    card.classList.toggle('dead', dead)
    card.classList.toggle('over', !dead)
    card.classList.add('shown')
    hush()
  }
  const write = (element: HTMLElement, value: string): boolean => {
    if (element.textContent === value) return false
    element.textContent = value
    return true
  }
  const mark = (world: World): void => {
    const passed = world.phase === 'travel' ? world.index : world.index + (world.phase === 'shut' ? 1 : 0)
    const key = `${world.seed}:${passed}:${world.saved.length}:${world.lost.length}`
    if (key === marked) return
    marked = key
    world.stops.forEach((stop, i) => {
      const rung = rungs[FIRST_FLOOR - stop.floor]
      if (!rung) return
      let kind = 'rung'
      if (i < passed) {
        if (world.lost.some((r) => r.floor === stop.floor)) kind += ' lost'
        else if (world.saved.some((r) => r.floor === stop.floor)) kind += ' saved'
        else kind += stop.visitors.some(isMonster) ? ' kept' : ' past'
      }
      rung.className = kind
    })
  }

  return {
    go,
    again,
    close,
    mute,
    resume,
    setPaused(on) {
      document.body.classList.toggle('paused', on)
      if (on) resume.focus({ preventScroll: true })
      else resume.blur()
    },
    loading(share) {
      go.textContent = `Loading ${Math.round(share * 100)}%`
    },
    ready() {
      go.disabled = false
      go.textContent = 'Start the shift'
    },
    fail(message) {
      body.textContent = `The elevator could not start. ${message}`
      go.textContent = 'Unavailable'
    },
    setMuted(muted) {
      mute.textContent = muted ? 'Sound off' : 'Sound on'
      mute.setAttribute('aria-pressed', String(!muted))
    },
    handle(event, world) {
      switch (event.type) {
        case 'leave':
          card.classList.remove('shown')
          if (world.index === world.stops.length - 1) say('One more floor.', 2)
          break
        case 'arrive':
          pending = event.stop.hint
          if (pending && world.index === 0) say(pending, 4)
          if (world.index === 4) say('Some of them only show the truth in the water.', 4)
          break
        case 'reveal':
          if (pending) say(pending, 2.5, true)
          pending = ''
          break
        case 'shut':
          if (event.people > 0) say(event.people > 1 ? 'You left them behind.' : 'You left someone behind.', 2.2, true)
          break
        case 'caught':
          hush()
          break
        case 'dead':
          open(
            [
              `Floor ${Math.round(world.floor)}`,
              'It got in',
              world.killer ? LESSONS[world.killer.tell] : '',
              'Retry this floor',
            ],
            world,
            true,
          )
          break
        case 'ground':
          say(world.saved.length ? 'Ground floor. Everyone out.' : 'Ground floor.', 3.5)
          break
        case 'escaped': {
          const n = world.saved.length
          const heading = n === world.total ? 'Everyone got out' : n === 0 ? 'Nobody got out' : `${n} got out`
          open(['Ground floor, morning', heading, verdict(world), 'Ride again'], world, false)
          break
        }
        default:
          break
      }
    },
    update(world) {
      const playing = world.phase !== 'title' && world.phase !== 'dead' && world.phase !== 'escaped'
      document.body.classList.toggle('playing', playing)
      document.body.classList.toggle('ready', world.phase === 'open')
      document.body.classList.toggle('leaving', world.phase === 'exiting')
      write(floor, floorName(world.floor))
      const down = Math.min(1, Math.max(0, (FIRST_FLOOR - world.floor) / (FIRST_FLOOR - GROUND_FLOOR)))
      car.style.transform = `translateX(${(down * (rungs.length - 1) * 100).toFixed(1)}%)`
      mark(world)
      if (write(saved, `${world.saved.length}/${world.total}`) && world.saved.length) {
        saved.classList.add('bump')
        setTimeout(() => saved.classList.remove('bump'), 180)
      }
    },
  }
}
