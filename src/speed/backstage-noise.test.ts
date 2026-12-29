import { describe, expect, it } from 'vitest'
import { createBackstageNoise, NOISE_LEVELS, noiseGain, type NoiseContext } from './backstage-noise'

/** A minimal fake of the Web Audio graph: records gains, connections and state. */
function fakeContext() {
  const log: string[] = []
  const param = (value = 0) => ({
    value,
    setTargetAtTime(v: number) {
      this.value = v
    },
    setValueAtTime(v: number) {
      this.value = v
    },
  })
  const node = (kind: string, extra: object = {}) => ({
    kind,
    connect(target: { kind?: string }) {
      log.push(`${kind}->${target.kind ?? 'param'}`)
    },
    ...extra,
  })
  const gains: { gain: ReturnType<typeof param> }[] = []
  let started = 0
  const ctx = {
    sampleRate: 8000,
    currentTime: 0,
    destination: { kind: 'destination' },
    state: 'suspended',
    createBuffer: (_c: number, length: number) => {
      const data = new Float32Array(length)
      return { getChannelData: () => data, data }
    },
    createBufferSource: () =>
      node('source', { buffer: null, loop: false, start: () => started++ }),
    createBiquadFilter: () => node('filter', { type: '', frequency: param(), Q: param() }),
    createGain: () => {
      const g = node('gain', { gain: param(1) }) as unknown as { gain: ReturnType<typeof param> }
      gains.push(g)
      return g
    },
    createOscillator: () => node('osc', { frequency: param(), start: () => started++, stop: () => {} }),
    resume: async () => {
      ctx.state = 'running'
    },
    suspend: async () => {
      ctx.state = 'suspended'
    },
    close: async () => {
      ctx.state = 'closed'
    },
  }
  return { ctx, log, gains, started: () => started }
}

describe('backstage noise', () => {
  it('has rising levels from Off', () => {
    expect(NOISE_LEVELS.map((l) => l.id)).toEqual(['off', 'light', 'busy', 'loud'])
    const gains = NOISE_LEVELS.map((l) => l.gain)
    expect(gains[0]).toBe(0)
    expect([...gains].sort((a, b) => a - b)).toEqual(gains)
  })

  it('creates the audio context only on the first play, at the chosen level', async () => {
    const fake = fakeContext()
    let created = 0
    const noise = createBackstageNoise({
      level: 'light',
      createContext: () => {
        created++
        return fake.ctx as unknown as NoiseContext
      },
      random: () => 0.7,
    })
    expect(created).toBe(0)
    noise.play()
    await Promise.resolve()
    expect(created).toBe(1)
    expect(fake.ctx.state).toBe('running')
    // Two looping noise sources and two slow LFOs; five tuning notes, each with an LFO; one scale.
    expect(fake.started()).toBe(4 + 10 + 1)
    expect(fake.log).toContain('gain->destination')
    const master = fake.gains[0]
    expect(master.gain.value).toBe(noiseGain('light'))
    noise.setLevel('loud')
    expect(noise.level).toBe('loud')
    expect(master.gain.value).toBe(noiseGain('loud'))
    noise.setLevel('off')
    expect(master.gain.value).toBe(0)

    noise.pause()
    await Promise.resolve()
    expect(fake.ctx.state).toBe('suspended')
    noise.play()
    await Promise.resolve()
    expect(created).toBe(1)
    noise.stop()
    await Promise.resolve()
    expect(fake.ctx.state).toBe('closed')
    noise.play()
    await Promise.resolve()
    expect(fake.ctx.state).toBe('closed')
  })

  it('fills its buffers with noise, not silence', () => {
    const fake = fakeContext()
    const buffers: Float32Array[] = []
    const ctx = {
      ...fake.ctx,
      createBuffer: (c: number, l: number) => {
        const b = fake.ctx.createBuffer(c, l)
        buffers.push(b.data)
        return b
      },
    }
    let n = 0
    const random = () => ((n = (n * 1103515245 + 12345) % 2147483648) / 2147483648)
    createBackstageNoise({ createContext: () => ctx as unknown as NoiseContext, random }).play()
    expect(buffers).toHaveLength(2)
    for (const b of buffers) {
      const rms = Math.sqrt(b.reduce((s, x) => s + x * x, 0) / b.length)
      expect(rms).toBeCloseTo(0.2, 2)
    }
  })

  it('talks in German behind the calls, one clip after another, leaving out a clip that fails (#252)', async () => {
    const fake = fakeContext()
    const sources: { buffer: unknown; onended?: () => void; start: () => void }[] = []
    const ctx = {
      ...fake.ctx,
      createBufferSource: () => {
        const s = fake.ctx.createBufferSource() as unknown as (typeof sources)[number]
        sources.push(s)
        return s
      },
      decodeAudioData: async (bytes: ArrayBuffer) => `clip ${bytes.byteLength}`,
    }
    const noise = createBackstageNoise({
      createContext: () => ctx as unknown as NoiseContext,
      voices: ['1', '2', 'missing', '4'],
      load: async (url) => {
        if (url === 'missing') throw new Error('404')
        return new ArrayBuffer(Number(url))
      },
    })
    noise.play()
    await new Promise((r) => setTimeout(r))
    const talk = sources.slice(2)
    expect(talk.map((s) => s.buffer)).toEqual(['clip 1', 'clip 2', 'clip 4'])
    talk[0].onended!()
    expect(sources).toHaveLength(6)
    noise.stop()
    talk[1].onended!()
    expect(sources).toHaveLength(6)
  })

  it('does nothing where Web Audio isn’t available', () => {
    const noise = createBackstageNoise({ createContext: () => null })
    expect(() => {
      noise.play()
      noise.setLevel('loud')
      noise.pause()
      noise.stop()
    }).not.toThrow()
    expect(noise.level).toBe('loud')
  })
})
