import { closeSide, lampLevel } from '../sim/panel.ts'
import type { Side, World } from '../sim/types.ts'
import { GLYPH_SIZE, GLYPHS, type Glyph } from './glyphs.ts'

interface Doors {
  buttons: Readonly<Record<Side, HTMLButtonElement>>
  update(world: World): void
}

const NAMES: Readonly<Record<Glyph, string>> = { open: 'Open the doors', shut: 'Shut the doors' }
const SVG = 'http://www.w3.org/2000/svg'

function drawing(glyph: Glyph): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('class', `glyph glyph-${glyph}`)
  svg.setAttribute('viewBox', `0 0 ${GLYPH_SIZE.width} ${GLYPH_SIZE.height}`)
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(SVG, 'path')
  path.setAttribute('d', GLYPHS[glyph])
  svg.append(path)
  return svg
}

export function createDoors(panel: HTMLElement, left: HTMLButtonElement, right: HTMLButtonElement): Doors {
  for (const button of [left, right]) button.prepend(drawing('open'), drawing('shut'))
  for (const slot of document.querySelectorAll<HTMLElement>('[data-glyph]'))
    slot.append(drawing(slot.dataset.glyph === 'open' ? 'open' : 'shut'))
  let close: Side | null = null
  let lamp = ''
  return {
    buttons: { left, right },
    update(world) {
      const level = lampLevel(world.panel).toFixed(2)
      if (level !== lamp) panel.style.setProperty('--lamp', level)
      lamp = level
      const side = closeSide(world)
      if (side === close) return
      close = side
      for (const [button, glyph] of [
        [side === 'left' ? left : right, 'shut'],
        [side === 'left' ? right : left, 'open'],
      ] as const) {
        button.dataset.does = glyph
        button.setAttribute('aria-label', NAMES[glyph])
      }
    },
  }
}
