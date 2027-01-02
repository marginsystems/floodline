import type { Side } from './sim/types.ts'

const KEYS: ReadonlyMap<string, Side> = new Map([
  ['Space', 'right'],
  ['Enter', 'right'],
  ['KeyE', 'right'],
  ['KeyD', 'right'],
  ['KeyC', 'right'],
  ['ArrowRight', 'right'],
  ['KeyA', 'left'],
  ['KeyQ', 'left'],
  ['ArrowLeft', 'left'],
])

export type Press = Side | 'close'

interface Button {
  press(code: string, repeat?: boolean): boolean
  tap(press?: Press): void
  pad(down: Side | null): void
  consume(): Press | null
  clear(): void
}

export function createButton(): Button {
  let pending: Press | null = null
  let held: Side | null = null
  return {
    press(code, repeat = false) {
      const side = KEYS.get(code)
      if (!side) return false
      if (!repeat) pending = side
      return true
    },
    tap(press = 'close') {
      pending = press
    },
    pad(down) {
      if (down && down !== held) pending = down
      held = down
    },
    consume() {
      const was = pending
      pending = null
      return was
    },
    clear() {
      pending = null
    },
  }
}
