const KEYS = new Set(['Space', 'Enter', 'KeyE', 'KeyC'])

interface Button {
  press(code: string, repeat?: boolean): boolean
  tap(): void
  pad(down: boolean): void
  consume(): boolean
  clear(): void
}

export function createButton(): Button {
  let pending = false
  let padHeld = false
  return {
    press(code, repeat = false) {
      if (!KEYS.has(code)) return false
      if (!repeat) pending = true
      return true
    },
    tap() {
      pending = true
    },
    pad(down) {
      if (down && !padHeld) pending = true
      padHeld = down
    },
    consume() {
      const was = pending
      pending = false
      return was
    },
    clear() {
      pending = false
    },
  }
}
