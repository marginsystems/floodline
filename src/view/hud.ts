import cast from '../generated/cast.json'
import type { Person, SimEvent, Tell, World } from '../sim/types.ts'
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

function face(person: Person, lost: boolean): HTMLElement {
  const tile = document.createElement('div')
  tile.className = lost ? 'face lost' : 'face'
  const [hx, hy] = cast[person].head[0]
  const zoom = 9
  const aspect = 3 * cast[person].aspect
  const u = hx / 3
  const v = 1 - hy
  const tall = (zoom / aspect) * (44 / 56)
  const px = ((u * zoom - 0.5) / (zoom - 1)) * 100
  const py = ((v * tall - 0.45) / (tall - 1)) * 100
  tile.style.backgroundImage = `url(cast/${person}.png)`
  tile.style.backgroundPosition = `${px}% ${py}%`
  return tile
}

export function createHud(): Hud {
  const text = (id: string): HTMLElement => find(id, HTMLElement)
  const card = text('#card')
  const kicker = text('#kicker')
  const title = text('#title')
  const body = text('#body')
  const rules = text('#rules')
  const faces = text('#faces')
  const floor = text('#floor')
  const saved = text('#saved')
  const hint = text('#hint')
  const go = find('#go', HTMLButtonElement)
  const again = find('#again', HTMLButtonElement)
  const close = find('#close', HTMLButtonElement)
  const mute = find('#mute', HTMLButtonElement)
  const resume = find('#resume', HTMLButtonElement)
  let timer = 0
  let swap = 0
  let pending = ''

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
    faces.replaceChildren(...world.saved.map((p) => face(p, false)), ...world.lost.map((p) => face(p, true)))
    card.classList.toggle('dead', dead)
    card.classList.add('shown')
    hush()
  }
  const write = (element: HTMLElement, value: string): boolean => {
    if (element.textContent === value) return false
    element.textContent = value
    return true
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
              `${world.killer ? LESSONS[world.killer.tell] : ''} ${world.saved.length} of ${world.total} residents were aboard. Score ${score(world)}.`,
              'Retry this floor',
            ],
            world,
            true,
          )
          break
        case 'escaped': {
          const n = world.saved.length
          const verdict =
            n === world.total
              ? 'Every resident walked out into the morning. Nothing followed.'
              : n === 0
                ? 'You rode down alone. The building is quiet now.'
                : `${world.lost.length} stayed behind in the dark. Things kept out: ${world.barred}.`
          open(
            [`Ground floor, score ${score(world)}`, `${n} of ${world.total} got out`, verdict, 'Ride again'],
            world,
            false,
          )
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
      write(floor, String(Math.round(world.floor)))
      if (write(saved, `${world.saved.length}/${world.total}`) && world.saved.length) {
        saved.classList.add('bump')
        setTimeout(() => saved.classList.remove('bump'), 180)
      }
    },
  }
}
