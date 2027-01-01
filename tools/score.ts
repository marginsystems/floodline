import { writeFileSync } from 'node:fs'

const RATE = 48000
const TAU = Math.PI * 2

interface Score {
  seconds: number
  dawn: number
  hits: number[]
}

const ease = (x: number): number => {
  const k = Math.min(1, Math.max(0, x))
  return k * k * (3 - 2 * k)
}

export function writeScore(path: string, { seconds, dawn, hits }: Score): void {
  const n = Math.ceil(seconds * RATE)
  const data = Buffer.alloc(44 + n * 4)
  data.write('RIFF', 0)
  data.writeUInt32LE(36 + n * 4, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(2, 22)
  data.writeUInt32LE(RATE, 24)
  data.writeUInt32LE(RATE * 4, 28)
  data.writeUInt16LE(4, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(n * 4, 40)

  const dark = [55, 55.4, 82.4, 110.6, 116.5, 164.8]
  const bright = [130.8, 196, 261.6, 329.6, 392, 493.9]
  let seed = 1
  let low = 0
  let pulse = 0
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    seed = (seed * 16807) % 2147483647
    low += (seed / 1073741823 - 1 - low) * 0.01
    const build = ease(t / Math.max(1, dawn))
    const night = ease(t / 2) * (1 - ease((t - dawn + 0.3) / 0.4))
    const day = ease((t - dawn) / 2.5) * (1 - ease((t - seconds + 1.5) / 1.5))
    let l = 0
    let r = 0
    if (night > 0) {
      dark.forEach((f, k) => {
        const swell = 0.6 + 0.4 * Math.sin(t * (0.3 + k * 0.17) + k)
        const level = (k < 2 ? 0.16 : 0.05 * (0.4 + build)) * swell * night
        const v = Math.sin(TAU * f * t) + 0.3 * Math.sin(TAU * f * 2 * t)
        l += v * level * (k % 2 ? 0.7 : 1)
        r += v * level * (k % 2 ? 1 : 0.7)
      })
      pulse += (1.1 + build * 0.9) / RATE
      const beat = pulse % 1
      const thump = Math.sin(TAU * 40 * beat) * Math.exp(-beat * 14) * 0.35 * build * night
      l += thump + low * 0.5 * night
      r += thump + low * 0.5 * night
    }
    if (day > 0)
      bright.forEach((f, k) => {
        const v = (Math.sin(TAU * f * t + k) + Math.sin(TAU * f * 1.003 * t)) * 0.025 * day
        const enter = ease((t - dawn - k * 0.35) / 1.5)
        l += v * enter * (k % 2 ? 0.6 : 1)
        r += v * enter * (k % 2 ? 1 : 0.6)
      })
    for (const hit of hits) {
      const a = t - hit
      if (a < 0 || a > 1.5) continue
      const phase = TAU * (38 * a + 3 * (1 - Math.exp(-a * 12)))
      const v = Math.sin(phase) * Math.exp(-a * 3.5) * 0.5 * ease(a / 0.005)
      l += v
      r += v
    }
    data.writeInt16LE(Math.round(Math.tanh(l) * 30000), 44 + i * 4)
    data.writeInt16LE(Math.round(Math.tanh(r) * 30000), 46 + i * 4)
  }
  writeFileSync(path, data)
}
