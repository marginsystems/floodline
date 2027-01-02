import assert from 'node:assert/strict'
import test from 'node:test'
import { createSound } from '../src/audio.ts'
import { createWorld } from '../src/sim/world.ts'

interface FakeParam {
  value: number
  calls: number
  setTargetAtTime(target: number, startTime: number, timeConstant: number): void
}

function fakeParam(): FakeParam {
  const param: FakeParam = {
    value: 0,
    calls: 0,
    setTargetAtTime(target) {
      param.value = target
      param.calls++
    },
  }
  return param
}

interface FakeNode {
  connect(target: unknown): unknown
}

function fakeNode(): FakeNode {
  return { connect: (target) => target }
}

interface FakeOscillator extends FakeNode {
  type: string
  frequency: FakeParam
  detune: FakeParam
  start(): void
}

interface FakeBuffer {
  getChannelData(): Float32Array
}

interface FakeSource extends FakeNode {
  buffer: FakeBuffer | null
  loop: boolean
  start(): void
}

interface FakeContext {
  state: string
  currentTime: number
  resumes: number
  suspends: number
  closed: boolean
  listeners: Map<string, Set<() => void>>
  params: FakeParam[]
  destination: FakeNode
  createGain(): FakeNode & { gain: FakeParam }
  createDynamicsCompressor(): FakeNode & { threshold: FakeParam; ratio: FakeParam }
  createWaveShaper(): FakeNode & { curve: Float32Array | null; oversample: string }
  createBiquadFilter(): FakeNode & { type: string; frequency: FakeParam; Q: FakeParam }
  createOscillator(): FakeOscillator
  createBufferSource(): FakeSource
  decodeAudioData(): Promise<FakeBuffer>
  resume(): Promise<void>
  suspend(): Promise<void>
  close(): Promise<void>
  addEventListener(type: string, fn: () => void): void
  removeEventListener(type: string, fn: () => void): void
}

function installFakeAudio(): { created: FakeContext[]; restore: () => void } {
  const created: FakeContext[] = []
  const globals = globalThis as Record<string, unknown>
  const prevAudio = globals.AudioContext
  const prevFetch = globals.fetch
  class MockAudioContext implements FakeContext {
    state = 'suspended'
    currentTime = 0
    resumes = 0
    suspends = 0
    closed = false
    listeners = new Map<string, Set<() => void>>()
    params: FakeParam[] = []
    destination = fakeNode()
    constructor() {
      created.push(this)
    }
    private track(): FakeParam {
      const p = fakeParam()
      this.params.push(p)
      return p
    }
    createGain(): FakeNode & { gain: FakeParam } {
      return { ...fakeNode(), gain: this.track() }
    }
    createDynamicsCompressor(): FakeNode & { threshold: FakeParam; ratio: FakeParam } {
      return { ...fakeNode(), threshold: this.track(), ratio: this.track() }
    }
    createWaveShaper(): FakeNode & { curve: Float32Array | null; oversample: string } {
      return { ...fakeNode(), curve: null, oversample: 'none' }
    }
    createBiquadFilter(): FakeNode & { type: string; frequency: FakeParam; Q: FakeParam } {
      return { ...fakeNode(), type: 'lowpass', frequency: this.track(), Q: this.track() }
    }
    createOscillator(): FakeOscillator {
      return { ...fakeNode(), type: 'sine', frequency: this.track(), detune: this.track(), start: () => undefined }
    }
    createBufferSource(): FakeSource {
      return { ...fakeNode(), buffer: null, loop: false, start: () => undefined }
    }
    decodeAudioData(): Promise<FakeBuffer> {
      const samples = new Float32Array([0.1, -0.1, 0.1, -0.1])
      return Promise.resolve({ getChannelData: () => samples })
    }
    resume(): Promise<void> {
      this.resumes++
      this.state = 'running'
      return Promise.resolve()
    }
    suspend(): Promise<void> {
      this.suspends++
      this.state = 'suspended'
      return Promise.resolve()
    }
    close(): Promise<void> {
      this.closed = true
      this.state = 'closed'
      return Promise.resolve()
    }
    addEventListener(type: string, fn: () => void): void {
      const set = this.listeners.get(type) ?? new Set<() => void>()
      set.add(fn)
      this.listeners.set(type, set)
    }
    removeEventListener(type: string, fn: () => void): void {
      this.listeners.get(type)?.delete(fn)
    }
  }
  globals.AudioContext = MockAudioContext
  globals.fetch = () =>
    Promise.resolve({ ok: true, status: 200, arrayBuffer: () => Promise.resolve(new ArrayBuffer(4)) })
  return {
    created,
    restore: () => {
      globals.AudioContext = prevAudio
      globals.fetch = prevFetch
    },
  }
}

test('sound memoizes steady param targets, guards muted resume, recovers from iOS interrupted, and closes cleanly', async () => {
  const { created, restore } = installFakeAudio()
  try {
    const sound = createSound(false)
    await sound.load()
    const ctx = created[0]
    assert.ok(ctx)
    assert.equal(ctx.resumes, 1)

    const world = createWorld(1)
    sound.update(world)
    const firstCalls = ctx.params.reduce((sum, p) => sum + p.calls, 0)
    assert.equal(firstCalls, 9)
    for (let i = 0; i < 60; i++) sound.update(world)
    const afterCalls = ctx.params.reduce((sum, p) => sum + p.calls, 0)
    assert.equal(afterCalls, firstCalls)

    ctx.state = 'interrupted'
    for (const listener of ctx.listeners.get('statechange') ?? []) listener()
    assert.equal(ctx.resumes, 2)

    sound.setMuted(true)
    const resumesBefore = ctx.resumes
    sound.hold(true)
    assert.equal(ctx.suspends, 1)
    sound.hold(false)
    assert.equal(ctx.resumes, resumesBefore)

    sound.close()
    assert.equal(ctx.closed, true)
    assert.equal(ctx.listeners.get('statechange')?.size ?? 0, 0)
  } finally {
    restore()
  }
})
