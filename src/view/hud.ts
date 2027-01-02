import { FIRST_FLOOR, GROUND_FLOOR, isMimic, isMonster } from '../sim/route.ts'
import { BARRED_POINTS, boarded, rank, RESCUE_POINTS, score } from '../sim/score.ts'
import type { Person, Rescue, Side, SimEvent, Tell, Visitor, World } from '../sim/types.ts'
import { STEP } from '../sim/world.ts'
import { createCaption } from './caption.ts'
import { createDoors } from './doors.ts'
import { floorName } from './levels.ts'
import { greeting, lineFor, type Moment } from './lines.ts'
import { SIGNS, type Sign } from './signs.ts'

const LESSONS: Readonly<Record<Tell, string>> = {
  none: '',
  eyes: 'Its eyes were glowing the whole way.',
  pin: 'It wore a red pin on its chest.',
  neck: 'It held its head tilted to one side.',
  hollow: 'The puddle held no reflection of it.',
  mirror: 'The puddle showed what it really was.',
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
  doors: Readonly<Record<Side, HTMLButtonElement>>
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

type Roll = (seconds: number) => void

function count(label: string, value: number | string, kind: string, order: number, rolls: Roll[]): HTMLElement {
  const cell = make('div', `count ${kind}`)
  cell.style.animationDelay = `${0.2 + order * 0.12}s`
  const number = make('dd', 'value', String(value))
  cell.append(make('dt', 'label', label), number)
  if (typeof value === 'number' && value > 0) {
    const began = 0.2 + order * 0.12
    number.textContent = '0'
    rolls.push((seconds) => {
      const k = Math.min(1, Math.max(0, (seconds - began) / 0.7))
      const shown = String(Math.round(value * (1 - (1 - k) ** 3)))
      if (number.textContent !== shown) number.textContent = shown
    })
  }
  return cell
}

const AWARD_TIME = 2.2
const LINE_TIME = 2.4

interface Passing {
  element: HTMLElement
  until: number
}

interface Passer {
  add(element: HTMLElement, now: number, seconds: number): void
  tick(now: number): void
  clear(now: number): void
}

const FADE_TIME = 0.6

function passer(host: HTMLElement, most: number): Passer {
  let live: Passing[] = []
  const drop = (item: Passing, now: number): void => {
    item.until = Math.min(item.until, now)
    item.element.classList.add('gone')
  }
  return {
    add(element, now, seconds) {
      const open = live.filter((item) => item.until > now)
      for (const item of open.slice(0, Math.max(0, open.length - most + 1))) drop(item, now)
      if (most > 1) {
        for (const item of live) if (item.until <= now) item.element.remove()
        live = open
        for (const item of open) item.until = now + seconds
      }
      host.append(element)
      live.push({ element, until: now + seconds })
    },
    tick(now) {
      if (live.length === 0) return
      for (const item of live) if (now >= item.until) drop(item, now)
      live = live.filter((item) => {
        if (now < item.until + FADE_TIME) return true
        item.element.remove()
        return false
      })
    },
    clear(now) {
      for (const item of live) item.until = Math.min(item.until, now)
    },
  }
}

function award(points: number, label: string): HTMLElement {
  const row = make('p', 'award')
  row.append(make('b', '', `+${points}`), make('span', '', label))
  return row
}

function badge(world: World): HTMLElement[] {
  const { grade, name } = rank(world)
  const text = make('div', 'named')
  text.append(make('span', 'label', 'Rank'), make('span', 'title', name))
  return [make('b', `grade grade-${grade.toLowerCase()}`, grade), text]
}

function verdict(world: World): string {
  const n = world.saved.length
  if (n === 0) return 'You rode down alone. The building is quiet now.'
  if (n >= world.savable) return 'You saved everyone you could reach. The others were trapped behind the things.'
  if (n >= world.savable * 0.7) return 'Most of them made it to the street. You will remember the ones who did not.'
  return 'A few walked out with you. The rest are still upstairs.'
}

function lesson(world: World): string {
  if (!world.killer) return ''
  if (world.killer.called)
    return `${world.panel.swapped ? 'It switched the buttons.' : 'You opened the doors for it.'} Press the arrows that point together.`
  if (world.killer.tell === 'stalker' && world.visitors.length === 1)
    return 'It came alone out of the dark. Shut the doors as soon as you see it.'
  const sign = LESSONS[world.killer.tell]
  return isMimic(world.killer) ? `${sign} Shut them out before they change.` : sign
}

function entry(sign: Sign): HTMLElement {
  const row = make('li', `sign sign-${sign.id}`)
  const mark = make('i', 'mark')
  mark.setAttribute('aria-hidden', 'true')
  row.append(mark, make('span', 'long', sign.rule), make('span', 'short', sign.short))
  return row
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
  const reel = text('#reel')
  const saved = text('#saved')
  const points = text('#points')
  const ranked = text('#rank')
  const awards = passer(text('#awards'), Infinity)
  const voice = passer(text('#voice'), 1)
  const greeted = new Set<number>()
  const hint = text('#hint')
  const descent = text('#descent')
  const go = find('#go', HTMLButtonElement)
  const again = find('#again', HTMLButtonElement)
  const doors = createDoors(
    text('#doors'),
    find('#press-left', HTMLButtonElement),
    find('#press-right', HTMLButtonElement),
  )
  const mute = find('#mute', HTMLButtonElement)
  const resume = find('#resume', HTMLButtonElement)
  const rungs = Array.from({ length: FIRST_FLOOR - GROUND_FLOOR + 1 }, (_, i) =>
    make('i', i === FIRST_FLOOR - GROUND_FLOOR ? 'rung ground' : 'rung'),
  )
  const car = make('b', 'car')
  descent.append(...rungs, car)
  text('#signs').append(...SIGNS.map(entry))
  const caption = createCaption()
  let pending = ''
  let marked = ''
  let rolls: Roll[] = []
  let lastPlaying = false
  let lastReady = false
  let lastOpening = false
  let lastCaught = false
  let lastLeaving = false
  let lastBad = false
  let lastShown = false
  let lastCar = ''

  const clock = (world: World): number => world.tick * STEP
  const say = (world: World, text: string, seconds: number, bad = false): void => {
    caption.say({ text, seconds, bad }, clock(world))
  }
  const speak = (world: World, visitor: Visitor, moment: Moment): void => {
    const line = lineFor(world, visitor, moment)
    if (!line) return
    const row = make('p', line.wrong ? 'line wrong' : 'line')
    if (line.who) row.append(make('span', 'label', line.who))
    row.append(make('span', 'said', line.text))
    voice.add(row, clock(world), LINE_TIME)
  }
  const open = (lines: [string, string, string, string], world: World, dead: boolean): void => {
    ;[kicker.textContent, title.textContent, body.textContent, go.textContent] = lines
    rules.hidden = true
    again.hidden = !dead
    const aboard = dead ? world.saved.length - boarded(world) : world.saved.length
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
          ['Best streak', world.best, ''],
          ['Retries', world.retries, ''],
          ['Score', score(world), 'total'],
        ]
    ranked.replaceChildren(...(dead ? [] : badge(world)))
    rolls = []
    tally.replaceChildren(...cells.map(([label, value, kind], i) => count(label, value, kind, i, rolls)))
    const all = [
      ...kept.map((rescue) => ({ rescue, lost: false })),
      ...world.lost.map((rescue) => ({ rescue, lost: true })),
    ].sort((a, b) => b.rescue.floor - a.rescue.floor)
    faces.replaceChildren(...all.map(({ rescue, lost }, i) => face(rescue, lost, i)))
    card.classList.toggle('dead', dead)
    card.classList.toggle('over', !dead)
    card.classList.add('shown')
    caption.hush(clock(world))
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
        if (world.lost.some((r) => r.floor === stop.floor && !r.stranded)) kind += ' lost'
        else if (world.saved.some((r) => r.floor === stop.floor)) kind += ' saved'
        else kind += stop.visitors.some(isMonster) ? ' kept' : ' past'
      }
      rung.className = kind
    })
  }

  return {
    go,
    again,
    doors: doors.buttons,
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
        case 'start':
          greeted.clear()
          awards.tick(Infinity)
          voice.tick(Infinity)
          caption.reset()
          break
        case 'leave':
          card.classList.remove('shown')
          voice.clear(clock(world) + 0.6)
          if (world.index === world.stops.length - 1 && !world.pries.includes(world.index))
            say(world, 'One more floor.', 2.2)
          break
        case 'arrive':
          pending = event.stop.hint
          if (pending && !event.stop.visitors.some(isMimic)) {
            say(world, pending, world.index === 0 ? 4 : 2.6)
            pending = ''
          }
          break
        case 'reveal':
          pending = ''
          greeted.add(event.visitor.id)
          break
        case 'board':
          awards.add(award(RESCUE_POINTS, 'Saved'), clock(world), AWARD_TIME)
          speak(world, event.visitor, 'thanks')
          break
        case 'close': {
          if (caption.bad) caption.hush(clock(world))
          pending = ''
          const left = world.visitors.find((v) => v.state === 'barred' && !isMonster(v))
          const caughtOut = world.visitors.find((v) => v.state === 'barred' && isMimic(v))
          if (left) speak(world, left, 'plea')
          else if (caughtOut) speak(world, caughtOut, 'unmasked')
          break
        }
        case 'shut':
          if (event.monsters > 0)
            awards.add(award(event.monsters * BARRED_POINTS, 'Kept out'), clock(world), AWARD_TIME)
          if (event.bonus > 0) awards.add(award(event.bonus, `${world.streak} in a row`), clock(world), AWARD_TIME)
          if (event.people > 0)
            say(world, event.people > 1 ? 'You left them behind.' : 'You left someone behind.', 2.2, true)
          else if (event.stranded > 0)
            say(
              world,
              event.stranded > 1 ? 'No way to reach the ones behind it.' : 'No way to reach the one behind it.',
              2.6,
            )
          break
        case 'pry':
          awards.clear(clock(world))
          voice.clear(clock(world))
          break
        case 'caught':
          caption.hush(clock(world))
          awards.clear(clock(world))
          voice.clear(clock(world))
          break
        case 'dead':
          open([`Floor ${Math.round(world.floor)}`, 'It got in', lesson(world), 'Retry this floor'], world, true)
          break
        case 'ground':
          say(world, world.saved.length ? 'Ground floor. Everyone out.' : 'Ground floor.', 3.5)
          break
        case 'escaped': {
          const n = world.saved.length
          const heading = n === 0 ? 'Nobody got out' : `${n} got out`
          open(['Ground floor, morning', heading, verdict(world), 'Ride again'], world, false)
          break
        }
        default:
          break
      }
    },
    update(world) {
      doors.update(world)
      const playing = world.phase !== 'title' && world.phase !== 'dead' && world.phase !== 'escaped'
      if (playing !== lastPlaying) {
        lastPlaying = playing
        document.body.classList.toggle('playing', playing)
      }
      const isReady = world.phase === 'open'
      if (isReady !== lastReady) {
        lastReady = isReady
        document.body.classList.toggle('ready', isReady)
      }
      const isOpening = world.phase === 'opening'
      if (isOpening !== lastOpening) {
        lastOpening = isOpening
        document.body.classList.toggle('opening', isOpening)
      }
      const isCaught = world.phase === 'caught'
      if (isCaught !== lastCaught) {
        lastCaught = isCaught
        document.body.classList.toggle('caught', isCaught)
      }
      if (pending && world.visitors.some((v) => isMimic(v) && v.state === 'walking' && v.age > 1 && v.z > -6.5)) {
        say(world, pending, 4.5, true)
        pending = ''
      }
      for (const visitor of world.visitors) {
        if (greeted.has(visitor.id)) continue
        const moment = greeting(world, visitor)
        if (!moment) continue
        greeted.add(visitor.id)
        speak(world, visitor, moment)
      }
      if (world.phase === 'dead' || world.phase === 'escaped') for (const roll of rolls) roll(world.clock)
      awards.tick(clock(world))
      voice.tick(clock(world))
      caption.tick(clock(world))
      write(hint, caption.text)
      if (caption.bad !== lastBad) {
        lastBad = caption.bad
        hint.classList.toggle('bad', caption.bad)
      }
      if (caption.shown !== lastShown) {
        lastShown = caption.shown
        hint.classList.toggle('shown', caption.shown)
      }
      write(points, String(score(world)))
      const isLeaving = world.phase === 'exiting'
      if (isLeaving !== lastLeaving) {
        lastLeaving = isLeaving
        document.body.classList.toggle('leaving', isLeaving)
      }
      const was = floor.textContent
      if (write(floor, floorName(world.floor)) && was && world.phase === 'travel') {
        reel.dataset.was = was
        reel.classList.remove('rolling')
        void reel.offsetWidth
        reel.classList.add('rolling')
      }
      const down = Math.min(1, Math.max(0, (FIRST_FLOOR - world.floor) / (FIRST_FLOOR - GROUND_FLOOR)))
      const carShift = `translateX(${(down * (rungs.length - 1) * 100).toFixed(1)}%)`
      if (carShift !== lastCar) {
        lastCar = carShift
        car.style.transform = carShift
      }
      mark(world)
      if (write(saved, `${world.saved.length}/${world.total}`) && world.saved.length) {
        saved.classList.add('bump')
        setTimeout(() => saved.classList.remove('bump'), 180)
      }
    },
  }
}
