import { EXIT_OPEN, sinceSnag, SNAG, travelSpeed } from './sim/descent.ts'
import { currentStop } from './sim/world.ts'
import type { Cast, SimEvent, World } from './sim/types.ts'

const CLIPS = [
  'breach_jumpscare',
  'breaker_trip',
  'door_pound_steel',
  'door_pry',
  'face_scream',
  'floodlight_clunk',
  'fluor_buzz_loop',
  'glass_scratch',
  'heartbeat_dread',
  'horror_reveal_sting',
  'jaw_bite',
  'monster_snap',
  'monster_strain',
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
  target: number
}

interface Tape {
  context: BaseAudioContext
  at: number
}

export interface Sound {
  unlock(): void
  load(): Promise<void>
  hold(on: boolean): void
  close(): void
  setMuted(muted: boolean): void
  muted(): boolean
  handle(event: SimEvent, world: World): void
  update(world: World): void
  drip(x: number, z: number): void
  thunder(near: number): void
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

const BEND = 0.6
const CEILING = 0.84
const REACH = 4

const STEPS = [0.72, 1.0, 1.25, 1.75, 2.05, 2.2, 2.42, 2.72]
const WEIGHT: Readonly<Record<Cast, number>> = {
  nurse: 1.12,
  clerk: 1,
  elder: 0.95,
  guard: 0.82,
  hoodie: 1.05,
  courier: 1.08,
  lady: 1.25,
  worker: 0.88,
  stalker: 0.62,
}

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

export function underCeiling(sample: number): number {
  const size = Math.abs(sample)
  const room = CEILING - BEND
  return size <= BEND ? sample : Math.sign(sample) * (BEND + room * Math.tanh((size - BEND) / room))
}

function createCeiling(audio: BaseAudioContext): { intake: GainNode; shaper: WaveShaperNode } {
  const intake = audio.createGain()
  const shaper = audio.createWaveShaper()
  intake.gain.value = 1 / REACH
  shaper.curve = Float32Array.from({ length: 8193 }, (_, i) => underCeiling((i / 4096 - 1) * REACH))
  shaper.oversample = '4x'
  intake.connect(shaper)
  return { intake, shaper }
}

export function thunderAfter(near: number): { delay: number; gain: number } {
  const close = Math.min(1, Math.max(0, near))
  return { delay: 0.25 + (1 - close) * 1.6, gain: 0.25 + close * 0.4 }
}

export function droneFor(world: World): { gain: number; cutoff: number } {
  if (world.phase === 'title' || world.phase === 'exiting' || world.phase === 'escaped') return { gain: 0, cutoff: 120 }
  const depth = Math.min(1, Math.max(0, world.index / Math.max(1, world.stops.length - 1)))
  const quiet = world.phase === 'dead' ? 0.4 : 1
  return { gain: (0.012 + depth * depth * 0.07) * quiet, cutoff: 140 + depth * 420 }
}

const DRONE: readonly [number, OscillatorType, number][] = [
  [55, 'sawtooth', 0.5],
  [55.6, 'sawtooth', 0.5],
  [82.4, 'triangle', 0.6],
  [116.5, 'sine', 0.35],
  [164.8, 'triangle', 0.25],
]

export type Knocks = (cast: Cast) => { duration: number; hits: readonly number[] }

function knocks({ duration, hits }: ReturnType<Knocks>, span: number): number[] {
  const out: number[] = []
  for (let start = 0; start < span && duration > 0.1; start += duration)
    for (const hit of hits.length ? hits : [0.2]) if (start + hit * duration < span) out.push(start + hit * duration)
  return out.length ? out : [0.1]
}

function remember(muted: boolean): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ muted }))
  } catch {
    return
  }
}

const GROAN = 1.3

function groan(): { pitch: Float32Array; loudness: Float32Array } {
  const pitch = new Float32Array(260)
  const loudness = new Float32Array(260)
  for (let i = 0; i < 260; i++) {
    const t = i / 259
    const slip = Math.sin(t * 190 * (1 - 0.45 * t)) * 0.5 + 0.5
    pitch[i] = 62 + 46 * Math.sin(t * 2.6) + 9 * Math.sin(t * 41) + slip * 14
    loudness[i] = 0.16 * Math.sin(Math.PI * Math.min(1, t * 1.02)) ** 0.7 * (0.25 + 0.75 * slip * slip)
  }
  loudness[259] = 0
  return { pitch, loudness }
}

export function createSound(
  forceMute: boolean,
  beat: Knocks = () => ({ duration: 1, hits: [0, 0.4, 0.7] }),
  tape?: Tape,
): Sound {
  let muted = !tape && (forceMute || storedMute())
  let ctx: BaseAudioContext | null = null
  let speaker: AudioContext | null = null
  const now = (): number => tape?.at ?? ctx?.currentTime ?? 0
  let master: GainNode | null = null
  let hall: BiquadFilterNode | null = null
  const buffers = new Map<Clip, AudioBuffer>()
  const trims = new Map<Clip, number>()
  const loops = new Map<Clip, Loop>()
  let hum: GainNode | null = null
  const motor: OscillatorNode[] = []
  let drone: GainNode | null = null
  let droneTone: BiquadFilterNode | null = null
  const pending: (() => void)[] = []
  let loading = false
  let held = false
  let lastDroneGain = NaN
  let lastDroneCutoff = NaN
  let lastHallFreq = NaN
  let lastHumGain = NaN
  let lastMotorDetune = NaN
  const changed = (next: number, prev: number, eps: number): boolean => !(Math.abs(next - prev) <= eps)

  const onStateChange = (): void => {
    if (!speaker || muted || held) return
    if ((speaker.state as string) === 'interrupted') speaker.resume().catch(() => undefined)
  }

  const play = (clip: Clip, voice: Voice = {}, outside = false): void => {
    const buffer = buffers.get(clip)
    if (!ctx || !master || !hall || muted) return
    if (!buffer) {
      if (loading && pending.length < 8) pending.push(() => play(clip, voice, outside))
      return
    }
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = voice.rate ?? 1
    const gain = ctx.createGain()
    const at = now() + (voice.delay ?? 0)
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
    const at = now() + delay
    osc.type = type
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(level, at + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
    osc.connect(gain).connect(master)
    osc.start(at)
    osc.stop(at + length)
  }

  const creak = (side: number): void => {
    if (!ctx || !master || muted) return
    play('switch_click', { gain: 0.35, rate: 0.6, pan: side * 0.5 }, true)
    const osc = ctx.createOscillator()
    const body = ctx.createBiquadFilter()
    const gain = ctx.createGain()
    const pan = ctx.createStereoPanner()
    const at = now() + 0.12
    const { pitch, loudness } = groan()
    osc.type = 'sawtooth'
    osc.frequency.setValueCurveAtTime(pitch, at, GROAN)
    gain.gain.value = 0
    gain.gain.setValueCurveAtTime(loudness, at, GROAN)
    body.type = 'bandpass'
    body.frequency.value = 1150
    body.Q.value = 2.2
    pan.pan.value = side * 0.5
    osc.connect(body).connect(gain).connect(pan).connect(master)
    osc.start(at)
    osc.stop(at + GROAN)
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
    loops.set(clip, { gain, trim: trims.get(clip) ?? 1, target: NaN })
  }

  const level = (clip: Clip, value: number): void => {
    const found = loops.get(clip)
    if (!ctx || !found) return
    const next = value * found.trim
    if (Math.abs(next - found.target) <= 1e-5) return
    found.target = next
    found.gain.gain.setTargetAtTime(next, now(), 0.15)
  }

  const start = async (): Promise<void> => {
    if (!tape) {
      speaker = new AudioContext()
      speaker.addEventListener('statechange', onStateChange)
      speaker.resume().catch(() => undefined)
    }
    const audio = tape?.context ?? speaker
    if (!audio) return
    ctx = audio
    lastDroneGain = NaN
    lastDroneCutoff = NaN
    lastHallFreq = NaN
    lastHumGain = NaN
    lastMotorDetune = NaN
    master = audio.createGain()
    master.gain.value = muted ? 0 : 0.8
    const limiter = audio.createDynamicsCompressor()
    limiter.threshold.value = -8
    limiter.ratio.value = 12
    const { intake, shaper } = createCeiling(audio)
    master.connect(limiter).connect(intake)
    shaper.connect(audio.destination)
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
      motor.push(osc)
    }
    drone = audio.createGain()
    drone.gain.value = 0
    droneTone = audio.createBiquadFilter()
    droneTone.type = 'lowpass'
    droneTone.frequency.value = 140
    droneTone.Q.value = 2
    droneTone.connect(drone).connect(master)
    for (const [freq, type, share] of DRONE) {
      const osc = audio.createOscillator()
      const part = audio.createGain()
      osc.type = type
      osc.frequency.value = freq
      part.gain.value = share
      osc.connect(part).connect(droneTone)
      osc.start()
    }
    const sway = audio.createOscillator()
    const depth = audio.createGain()
    sway.frequency.value = 0.13
    depth.gain.value = 60
    sway.connect(depth).connect(droneTone.frequency)
    sway.start()
    loading = true
    await Promise.all(
      CLIPS.map(async (clip) => {
        try {
          const response = await fetch(`audio/${clip}.mp3`)
          if (!response.ok) throw Error(`${clip} answered ${response.status}`)
          const buffer = await audio.decodeAudioData(await response.arrayBuffer())
          buffers.set(clip, buffer)
          trims.set(clip, trimFor(buffer.getChannelData(0)))
        } catch (error) {
          console.warn('A sound did not load', error)
        }
      }),
    )
    loading = false
    for (const replay of pending.splice(0)) replay()
    loop('rain_booth_loop', false)
    loop('fluor_buzz_loop', true)
    loop('heartbeat_dread', false)
  }

  return {
    load: start,
    unlock() {
      if (muted) return
      if (!ctx)
        start().catch((error: unknown) => {
          ctx = speaker = null
          console.warn('Sound is unavailable', error)
        })
      else if (speaker && speaker.state !== 'running') speaker.resume().catch(() => undefined)
    },
    hold(on) {
      held = on
      if (!speaker) return
      if (on) speaker.suspend().catch(() => undefined)
      else if (!muted) speaker.resume().catch(() => undefined)
    },
    close() {
      if (speaker) {
        speaker.removeEventListener('statechange', onStateChange)
        speaker.close().catch(() => undefined)
      }
      ctx = null
      speaker = null
      master = null
      hall = null
      hum = null
      drone = null
      droneTone = null
      motor.length = 0
      loops.clear()
      pending.length = 0
      loading = false
    },
    setMuted(value) {
      muted = value
      remember(muted)
      if (ctx && master) master.gain.setTargetAtTime(muted ? 0 : 0.8, now(), 0.05)
      if (!muted) this.unlock()
    },
    muted: () => muted,
    drip(x, z) {
      if (Math.random() < 0.35) tone(900 + Math.random() * 900 + x * 100, 0.08, 0.02 * Math.max(0.2, 1 + z / 12))
    },
    thunder(near) {
      play('thunder_coastal', { ...thunderAfter(near), rate: 0.9 + Math.random() * 0.15 }, true)
    },
    update(world) {
      if (!ctx || !hall || !hum) return
      const at = now()
      if (drone && droneTone) {
        const { gain, cutoff } = droneFor(world)
        if (changed(gain, lastDroneGain, 1e-5)) {
          lastDroneGain = gain
          drone.gain.setTargetAtTime(gain, at, 0.8)
        }
        if (changed(cutoff, lastDroneCutoff, 1e-3)) {
          lastDroneCutoff = cutoff
          droneTone.frequency.setTargetAtTime(cutoff, at, 0.8)
        }
      }
      const blackout = currentStop(world)?.mood === 'blackout'
      const out = world.phase === 'exiting' || world.phase === 'escaped'
      const hallFreq = 300 + world.door * 9000
      if (changed(hallFreq, lastHallFreq, 1e-2)) {
        lastHallFreq = hallFreq
        hall.frequency.setTargetAtTime(hallFreq, at, 0.05)
      }
      const speed = travelSpeed(world)
      const humGain = out ? 0 : 0.015 + speed * 0.11
      if (changed(humGain, lastHumGain, 1e-5)) {
        lastHumGain = humGain
        hum.gain.setTargetAtTime(humGain, at, 0.12)
      }
      const detune = speed * 500
      if (changed(detune, lastMotorDetune, 1e-2)) {
        lastMotorDetune = detune
        for (const osc of motor) osc.detune.setTargetAtTime(detune, at, 0.12)
      }
      level('rain_booth_loop', out ? 0.06 : 0.15 + world.door * 0.15)
      level('fluor_buzz_loop', out || blackout ? 0 : world.door * 0.12)
      const near = blackout || world.visitors.some((v) => v.state === 'walking' && v.z > -6)
      const since = sinceSnag(world)
      const trapped = since > 0.3 && since < SNAG.resume
      level('heartbeat_dread', trapped || (world.phase === 'open' && near) ? 0.45 : 0)
    },
    handle(event) {
      switch (event.type) {
        case 'push':
          play('switch_click', { gain: 0.8 })
          tone(150, 0.07, 0.05, 0, 'triangle')
          break
        case 'flicker':
          play('switch_click', { gain: 0.07, rate: 1.7 })
          break
        case 'arrive':
          tone(659, 1.4, 0.12)
          tone(523, 1.8, 0.12, 0.35)
          play('shutter_open', { gain: 0.6, rate: 1.3, from: 0.95, length: 0.9 })
          if (event.stop.mood === 'blackout') play('breaker_trip', { gain: 0.5, delay: 0.6 }, true)
          else play('floodlight_clunk', { gain: 0.4, from: 0.75, delay: 1 }, true)
          break
        case 'step': {
          if (!buffers.has('wet_footsteps_prowl')) break
          const v = event.visitor
          const near = Math.min(1, Math.max(0.08, 1 + v.z / 12))
          const crowd = v.state === 'leaving' ? 0.6 : 1
          play(
            'wet_footsteps_prowl',
            {
              gain: near * crowd * (v.gait === 'run' ? 1.1 : 0.7),
              rate: WEIGHT[v.cast] * (0.94 + Math.random() * 0.12),
              from: STEPS[Math.floor(Math.random() * STEPS.length)],
              length: 0.3,
              pan: v.x,
            },
            true,
          )
          break
        }
        case 'creak':
          creak(event.visitor.side)
          break
        case 'reveal':
          play('horror_reveal_sting', { gain: 0.45, rate: 0.9 + Math.random() * 0.2 })
          play('breaker_trip', { gain: 0.25, length: 0.6 }, true)
          break
        case 'board':
          tone(392, 0.6, 0.06, 0, 'triangle')
          tone(587, 0.9, 0.06, 0.1, 'triangle')
          break
        case 'close':
          play('shutter_slam', { gain: 0.7, rate: 1.1 })
          break
        case 'snap':
          play('monster_snap', { gain: 1, rate: 0.95 + Math.random() * 0.1 })
          tone(48, 0.5, 0.16, 0.02)
          break
        case 'pry':
          play('monster_strain', { gain: 0.5, from: 0.4, rate: 0.95 + Math.random() * 0.1 })
          play('glass_scratch', { gain: 0.35, rate: 0.7 })
          break
        case 'heave':
          play('door_pry', { gain: 0.26 + event.strength * 0.2, from: 0.3 + event.strength * 1.6, length: 0.55 })
          play('door_pound_steel', { gain: 0.22 + event.strength * 0.16, rate: 0.7 })
          tone(44, 0.4, 0.12, 0, 'triangle')
          break
        case 'slam':
          play('shutter_slam', { gain: 0.65, rate: 0.95 })
          play('door_pound_steel', { gain: 0.35, rate: 0.6, delay: 0.03 })
          tone(38, 0.7, 0.16)
          break
        case 'shut':
          if (event.people > 0) {
            tone(220, 1.2, 0.08, 0.2, 'triangle')
            tone(208, 1.4, 0.08, 0.5, 'triangle')
          } else if (event.bonus > 0) {
            const lift = 1 + event.bonus / 80
            tone(523 * lift, 0.5, 0.035, 0.15, 'triangle')
            tone(784 * lift, 0.7, 0.035, 0.25, 'triangle')
          }
          break
        case 'pound':
          for (const delay of knocks(beat(event.visitor.cast), 1.5))
            play('door_pound_steel', { gain: 0.5, delay, rate: 0.85 + Math.random() * 0.2, pan: event.visitor.x })
          play('glass_scratch', { gain: 0.4, delay: 0.5 })
          break
        case 'knock':
          for (const delay of knocks(beat(event.visitor.cast), 1.3))
            play('door_pound_steel', { gain: 0.45, delay, rate: 1.5 + Math.random() * 0.2, pan: event.visitor.x }, true)
          break
        case 'leave':
          tone(70, 0.5, 0.12, 0, 'triangle')
          tone(52, 0.7, 0.1, 0.05)
          break
        case 'halt':
          play('shutter_slam', { gain: 0.62, rate: 0.62 })
          play('breaker_trip', { gain: 0.5, delay: 0.05 })
          tone(41, 1.1, 0.14, 0, 'triangle')
          break
        case 'thud':
          play('door_pound_steel', {
            gain: event.close ? 0.42 : 0.3,
            rate: event.close ? 0.62 : 0.5,
            pan: event.close ? 0.3 : -0.35,
          })
          tone(event.close ? 46 : 38, 0.5, 0.09, 0, 'triangle')
          if (event.close) play('glass_scratch', { gain: 0.3, delay: 0.3, rate: 0.6, pan: 0.3 })
          break
        case 'drop':
          play('horror_reveal_sting', { gain: 0.5, rate: 1.05 })
          play('door_pound_steel', { gain: 0.34, delay: 0.1, rate: 1.1, pan: 0.2 })
          play('door_pound_steel', { gain: 0.34, delay: 0.22, rate: 0.95, pan: 0.4 })
          play('glass_scratch', { gain: 0.45, delay: 0.8, rate: 1.1, pan: 0.3 })
          break
        case 'resume':
          play('floodlight_clunk', { gain: 0.5, from: 0.75 })
          tone(52, 0.7, 0.1, 0.05)
          break
        case 'caught':
          play('breach_jumpscare', { gain: 2.1 })
          play('face_scream', { gain: 0.9, delay: 0.08 })
          play('jaw_bite', { gain: 1.1, delay: 0.5, from: 0.25 })
          break
        case 'ground':
          tone(659, 1.4, 0.1)
          tone(784, 2, 0.1, 0.35)
          play('shutter_open', { gain: 0.5, rate: 1.1, from: 0.95, length: EXIT_OPEN })
          ;[196, 262, 330, 392].forEach((f, i) => tone(f, 5, 0.05, 0.8 + i * 0.5, 'triangle'))
          break
        case 'escaped':
          ;[262, 330, 392, 523].forEach((f, i) => tone(f, 3, 0.06, i * 0.25, 'triangle'))
          break
        default:
          break
      }
    },
  }
}
