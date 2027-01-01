import { createSound, type Knocks, type Sound } from './audio.ts'

interface Recorder {
  sound: Sound
  roll(seconds: number): void
  cut(): Promise<string>
}

const RATE = 48000

function wav(buffer: AudioBuffer): string {
  const n = buffer.length
  const view = new DataView(new ArrayBuffer(44 + n * 4))
  const text = (at: number, s: string): void => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, 36 + n * 4, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 2, true)
  view.setUint32(24, RATE, true)
  view.setUint32(28, RATE * 4, true)
  view.setUint16(32, 4, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, n * 4, true)
  const left = buffer.getChannelData(0)
  const right = buffer.getChannelData(1)
  const pcm = (v: number): number => Math.round(Math.max(-1, Math.min(1, v)) * 32767)
  for (let i = 0; i < n; i++) {
    view.setInt16(44 + i * 4, pcm(left[i]), true)
    view.setInt16(46 + i * 4, pcm(right[i]), true)
  }
  const bytes = new Uint8Array(view.buffer)
  let raw = ''
  for (let i = 0; i < bytes.length; i += 32768) raw += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(raw)
}

export async function record(seconds: number, beat: Knocks): Promise<Recorder> {
  const context = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE)
  const tape = { context, at: 0 }
  const sound = createSound(false, beat, tape)
  await sound.load()
  return {
    sound,
    roll(by) {
      tape.at += by
    },
    cut: async () => wav(await context.startRendering()),
  }
}
