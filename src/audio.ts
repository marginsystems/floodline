import type { SimEvent, World } from './sim/types.ts'

const CLIPS = [
  'breach_jumpscare',
  'breaker_trip',
  'door_pound_steel',
  'floodlight_clunk',
  'fluor_buzz_loop',
  'glass_scratch',
  'heartbeat_dread',
  'horror_reveal_sting',
  'rain_booth_loop',
  'shutter_open',
  'shutter_slam',
  'switch_click',
  'thunder_coastal',
  'wet_footsteps_prowl',
] as const
type Clip = (typeof CLIPS)[number]

interface Voice {
  gain?: number
  rate?: number
  pan?: number
  from?: number
  length?: number
  delay?: number
}

interface Loop {
  gain: GainNode
  trim: number
}

interface Sound {
  unlock(): void
  hold(on: boolean): void
  setMuted(muted: boolean): void
  muted(): boolean
  handle(event: SimEvent, world: World): void
  update(world: World): void
  drip(x: number, z: number): void
}

const KEY = 'floodline.audio'

function storedMute(): boolean {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return typeof saved === 'object' && saved !== null && 'muted' in saved && saved.muted === true
  } catch {
    return false
  }
}

const STEPS = [0.72, 1.0, 1.25, 1.75, 2.05, 2.2, 2.42, 2.72]

export function trimFor(samples: Float32Array): number {
  let peak = 0
  let sum = 0
  for (const s of samples) {
    peak = Math.max(peak, Math.abs(s))
    sum += s * s
  }
  const rms = Math.sqrt(sum / Math.max(1, samples.length))
  if (rms < 1e-5) return 1
  return Math.min(0.12 / rms, 2.5 / peak, 30)
}

function remember(muted: boolean): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ muted }))
  } catch {
    return
  }
}

export function createSound(forceMute: boolean): Sound {
  let muted = forceMute || storedMute()
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  let hall: BiquadFilterNode | null = null
  const buffers = new Map<Clip, AudioBuffer>()
  const trims = new Map<Clip, number>()
  const loops = new Map<Clip, Loop>()
  let hum: GainNode | null = null
  const pending: (() => void)[] = []

  const play = (clip: Clip, voice: Voice = {}, outside = false): void => {
    const buffer = buffers.get(clip)
    if (!ctx || !master || !hall || muted) return
    if (!buffer) {
      pending.push(() => play(clip, voice, outside))
      return
    }
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = voice.rate ?? 1
    const gain = ctx.createGain()
    const at = ctx.currentTime + (voice.delay ?? 0)
    const level = (voice.gain ?? 1) * (trims.get(clip) ?? 1)
    gain.gain.setValueAtTime(level, at)
    if (voice.length) {
      gain.gain.setValueAtTime(level, at + voice.length * 0.6)
      gain.gain.linearRampToValueAtTime(0, at + voice.length)
    }
    const pan = ctx.createStereoPanner()
    pan.pan.value = Math.max(-1, Math.min(1, voice.pan ?? 0))
    source
      .connect(gain)
      .connect(pan)
      .connect(outside ? hall : master)
    source.start(at, voice.from ?? 0, voice.length ? voice.length * (voice.rate ?? 1) : undefined)
  }

  const tone = (freq: number, length: number, level: number, delay = 0, type: OscillatorType = 'sine'): void => {
    if (!ctx || !master || muted) return
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const at = ctx.currentTime + delay
    osc.type = type
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(level, at + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
    osc.connect(gain).connect(master)
    osc.start(at)
    osc.stop(at + length)
  }

  const loop = (clip: Clip, outside: boolean): void => {
    const buffer = buffers.get(clip)
    if (!ctx || !master || !hall || !buffer) return
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.loop = true
    const gain = ctx.createGain()
    gain.gain.value = 0
    source.connect(gain).connect(outside ? hall : master)
    source.start()
    loops.set(clip, { gain, trim: trims.get(clip) ?? 1 })
  }

  const level = (clip: Clip, value: number): void => {
    const found = loops.get(clip)
    if (ctx && found) found.gain.gain.setTargetAtTime(value * found.trim, ctx.currentTime, 0.15)
  }

  const start = async (): Promise<void> => {
    const audio = new AudioContext()
    ctx = audio
    master = audio.createGain()
    master.gain.value = muted ? 0 : 0.8
    const limiter = audio.createDynamicsCompressor()
    limiter.threshold.value = -8
    limiter.ratio.value = 12
    master.connect(limiter).connect(audio.destination)
    hall = audio.createBiquadFilter()
    hall.type = 'lowpass'
    hall.frequency.value = 800
    hall.connect(master)
    hum = audio.createGain()
    hum.gain.value = 0
    hum.connect(master)
    for (const [freq, type] of [
      [48, 'sawtooth'],
      [72.5, 'triangle'],
    ] as const) {
      const osc = audio.createOscillator()
      const filter = audio.createBiquadFilter()
      osc.type = type
      osc.frequency.value = freq
      filter.frequency.value = 160
      osc.connect(filter).connect(hum)
      osc.start()
    }
    await Promise.all(
      CLIPS.map(async (clip) => {
        const response = await fetch(`audio/${clip}.mp3`)
        const buffer = await audio.decodeAudioData(await response.arrayBuffer())
        buffers.set(clip, buffer)
        trims.set(clip, trimFor(buffer.getChannelData(0)))
      }),
    )
    for (const replay of pending.splice(0)) replay()
    loop('rain_booth_loop', false)
    loop('fluor_buzz_loop', true)
    loop('heartbeat_dread', false)
  }

  return {
    unlock() {
      if (muted) return
      if (!ctx)
        start().catch((error: unknown) => {
          ctx?.close().catch(() => undefined)
          ctx = null
          console.warn('Sound is unavailable', error)
        })
      else if (ctx.state !== 'running') ctx.resume().catch(() => undefined)
    },
    hold(on) {
      if (ctx) (on ? ctx.suspend() : ctx.resume()).catch(() => undefined)
    },
    setMuted(value) {
      muted = value
      remember(muted)
      if (ctx && master) master.gain.setTargetAtTime(muted ? 0 : 0.8, ctx.currentTime, 0.05)
      if (!muted) this.unlock()
    },
    muted: () => muted,
    drip(x, z) {
      if (Math.random() < 0.35) tone(900 + Math.random() * 900 + x * 100, 0.08, 0.02 * Math.max(0.2, 1 + z / 12))
    },
    update(world) {
      if (!ctx || !hall || !hum) return
      hall.frequency.setTargetAtTime(300 + world.door * 9000, ctx.currentTime, 0.05)
      hum.gain.setTargetAtTime(world.phase === 'travel' ? 0.12 : 0.015, ctx.currentTime, 0.2)
      level('rain_booth_loop', world.phase === 'escaped' ? 0.08 : 0.15 + world.door * 0.15)
      level('fluor_buzz_loop', world.door * 0.12)
      const near = world.visitors.some((v) => v.state === 'walking' && v.z > -6)
      level('heartbeat_dread', world.phase === 'open' && near ? 0.45 : 0)
    },
    handle(event) {
      switch (event.type) {
        case 'start':
          play('switch_click')
          break
        case 'arrive':
          tone(659, 1.4, 0.12)
          tone(523, 1.8, 0.12, 0.35)
          play('shutter_open', { gain: 0.6, rate: 1.3, from: 0.95, length: 0.9 })
          play('floodlight_clunk', { gain: 0.4, from: 0.75, delay: 1.3 }, true)
          if (event.stop.mood === 'dark' || Math.random() < 0.3)
            play('thunder_coastal', { gain: 0.35, delay: 0.5 }, true)
          break
        case 'step': {
          if (!buffers.has('wet_footsteps_prowl')) break
          const v = event.visitor
          const near = Math.max(0.08, 1 + v.z / 12)
          play(
            'wet_footsteps_prowl',
            {
              gain: near * (v.running ? 1.1 : 0.7),
              rate: (v.cast === 'stalker' ? 0.6 : 0.9) + Math.random() * 0.25,
              from: STEPS[Math.floor(Math.random() * STEPS.length)],
              length: 0.3,
              pan: v.x,
            },
            true,
          )
          break
        }
        case 'reveal':
          if (event.visitor.tell !== 'mirror' && event.visitor.tell !== 'hollow') {
            play('horror_reveal_sting', { gain: 0.45, rate: 0.9 + Math.random() * 0.2 })
            play('breaker_trip', { gain: 0.25, length: 0.6 }, true)
          }
          break
        case 'board':
          tone(392, 0.6, 0.06, 0, 'triangle')
          tone(587, 0.9, 0.06, 0.1, 'triangle')
          break
        case 'close':
          play('switch_click', { gain: 0.8 })
          play('shutter_slam', { gain: 0.7, rate: 1.1 })
          break
        case 'shut':
          if (event.people > 0) {
            tone(220, 1.2, 0.08, 0.2, 'triangle')
            tone(208, 1.4, 0.08, 0.5, 'triangle')
          }
          break
        case 'pound':
          for (const delay of [0, 0.38, 0.7]) play('door_pound_steel', { gain: 1.2, delay, rate: 0.9 + delay * 0.3 })
          play('glass_scratch', { gain: 0.4, delay: 0.5 })
          break
        case 'caught':
          play('breach_jumpscare', { gain: 1.6 })
          break
        case 'escaped':
          ;[262, 330, 392, 523].forEach((f, i) => tone(f, 3, 0.07, i * 0.25, 'triangle'))
          play('shutter_open', { gain: 0.6, rate: 0.8, from: 0.95 })
          break
        default:
          break
      }
    },
  }
}
