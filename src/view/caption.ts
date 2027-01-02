export const SWAP_TIME = 0.5

interface Line {
  text: string
  seconds: number
  bad: boolean
}

interface Caption {
  text: string
  bad: boolean
  shown: boolean
  say(line: Line, now: number): void
  hush(now: number): void
  tick(now: number): void
  reset(): void
}

export function createCaption(): Caption {
  let next: (Line & { from: number }) | null = null
  let until = 0
  let hidden = -Infinity
  const caption: Caption = {
    text: '',
    bad: false,
    shown: false,
    say(line, now) {
      caption.hush(now)
      next = { ...line, from: Math.max(now, hidden + SWAP_TIME) }
      caption.tick(now)
    },
    hush(now) {
      next = null
      if (!caption.shown) return
      caption.shown = false
      hidden = now
    },
    tick(now) {
      if (next && now >= next.from) {
        caption.text = next.text
        caption.bad = next.bad
        caption.shown = true
        until = now + next.seconds
        next = null
      } else if (caption.shown && now >= until) caption.hush(now)
    },
    reset() {
      next = null
      caption.shown = false
      hidden = -Infinity
    },
  }
  return caption
}
