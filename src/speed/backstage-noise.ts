/**
 * Backstage noise for the Inspizient call drill (#37): a bed of murmur and rumble made with
 * Web Audio, played under Ines's calls at a level the learner chooses. It is separate from
 * the calls themselves (clips or speech synthesis), so the clean voice is never altered and
 * the level can change mid-call. Nothing is downloaded: the noise is generated on the device.
 */

export type NoiseLevel = 'off' | 'light' | 'busy' | 'loud'

/**
 * The selectable levels. `gain` scales a bed whose loudness is about −14 dBFS RMS at gain 1,
 * so with calls normalised to −16 LUFS, Loud is roughly as loud as the voice, Busy about
 * 8 dB under it and Light about 14 dB under it. Speech synthesis has no fixed loudness, so
 * where a call has no clip yet the balance is only approximate.
 */
export const NOISE_LEVELS: readonly { id: NoiseLevel; label: string; gain: number }[] = [
  { id: 'off', label: 'Off', gain: 0 },
  { id: 'light', label: 'Light', gain: 0.2 },
  { id: 'busy', label: 'Busy', gain: 0.4 },
  { id: 'loud', label: 'Loud', gain: 0.8 },
]

export const DEFAULT_NOISE_LEVEL: NoiseLevel = 'busy'

export const noiseGain = (level: NoiseLevel) => NOISE_LEVELS.find((l) => l.id === level)?.gain ?? 0

/** Seconds of noise generated, then looped. */
const NOISE_SECONDS = 4
/** Seconds the level takes to settle when it changes (time constant), so it never clicks. */
const LEVEL_RAMP = 0.08

/** The parts of the Web Audio API used here, so tests can pass a fake. */
export type NoiseContext = Pick<
  AudioContext,
  | 'createBuffer'
  | 'createBufferSource'
  | 'createBiquadFilter'
  | 'createGain'
  | 'createOscillator'
  | 'destination'
  | 'currentTime'
  | 'sampleRate'
  | 'resume'
  | 'suspend'
  | 'close'
>

export interface BackstageNoise {
  readonly level: NoiseLevel
  /** Changes the level, at once if the noise is playing. */
  setLevel(level: NoiseLevel): void
  /** Starts (or resumes) the noise at the current level. Call it from a user gesture the first time. */
  play(): void
  /** Silences the noise until the next `play()`. */
  pause(): void
  /** Stops for good and frees the audio context. */
  stop(): void
}

export interface BackstageNoiseOptions {
  level?: NoiseLevel
  /** Creates the audio context; null when Web Audio isn't available. Defaults to the browser's. */
  createContext?: () => NoiseContext | null
  /** Random source for the noise samples, injectable for tests. */
  random?: () => number
}

function browserContext(): NoiseContext | null {
  const Ctor =
    globalThis.AudioContext ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  try {
    return new Ctor()
  } catch {
    return null
  }
}

/** Pink noise (Paul Kellet's filter), scaled to an RMS of about 0.2. */
function pinkNoise(length: number, random: () => number): Float32Array {
  const out = new Float32Array(length)
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0
  for (let i = 0; i < length; i++) {
    const white = random() * 2 - 1
    b0 = 0.99886 * b0 + white * 0.0555179
    b1 = 0.99332 * b1 + white * 0.0750759
    b2 = 0.969 * b2 + white * 0.153852
    b3 = 0.8665 * b3 + white * 0.3104856
    b4 = 0.55 * b4 + white * 0.5329522
    b5 = -0.7616 * b5 - white * 0.016898
    out[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362
    b6 = white * 0.115926
  }
  return normalise(out, 0.2)
}

/** Brown noise (integrated white noise), scaled to an RMS of about 0.2. */
function brownNoise(length: number, random: () => number): Float32Array {
  const out = new Float32Array(length)
  let last = 0
  for (let i = 0; i < length; i++) {
    last = (last + 0.02 * (random() * 2 - 1)) / 1.02
    out[i] = last
  }
  return normalise(out, 0.2)
}

function normalise(samples: Float32Array, rms: number): Float32Array {
  let sum = 0
  for (const s of samples) sum += s * s
  const current = Math.sqrt(sum / (samples.length || 1))
  if (current > 0) for (let i = 0; i < samples.length; i++) samples[i] *= rms / current
  return samples
}

/**
 * Backstage noise: crowd murmur (pink noise in the speech band, swelling and fading slowly)
 * over a low rumble of the house. The audio context is created on the first `play()`, so it
 * starts from the learner's tap. Where Web Audio isn't available every call is a no-op.
 */
export function createBackstageNoise(opts: BackstageNoiseOptions = {}): BackstageNoise {
  const createContext = opts.createContext ?? browserContext
  const random = opts.random ?? Math.random
  let level: NoiseLevel = opts.level ?? DEFAULT_NOISE_LEVEL
  let ctx: NoiseContext | null | undefined
  let master: GainNode | undefined
  let stopped = false

  const setup = (): boolean => {
    if (ctx !== undefined) return ctx !== null
    ctx = createContext()
    if (!ctx) return false
    const c = ctx
    const length = Math.round(c.sampleRate * NOISE_SECONDS)
    const loop = (samples: Float32Array) => {
      const buffer = c.createBuffer(1, length, c.sampleRate)
      buffer.getChannelData(0).set(samples)
      const source = c.createBufferSource()
      source.buffer = buffer
      source.loop = true
      return source
    }
    master = c.createGain()
    master.gain.value = noiseGain(level)
    master.connect(c.destination)

    // Murmur: voices in the corridor, swelling and fading at two slow, unrelated rates.
    const murmur = loop(pinkNoise(length, random))
    const band = c.createBiquadFilter()
    band.type = 'bandpass'
    band.frequency.value = 700
    band.Q.value = 0.8
    const swell = c.createGain()
    swell.gain.value = 0.7
    for (const [hz, depth] of [
      [0.23, 0.25],
      [0.71, 0.15],
    ]) {
      const lfo = c.createOscillator()
      lfo.frequency.value = hz
      const amount = c.createGain()
      amount.gain.value = depth
      lfo.connect(amount)
      amount.connect(swell.gain)
      lfo.start()
    }
    murmur.connect(band)
    band.connect(swell)
    swell.connect(master)
    murmur.start()

    // Rumble: the house's machinery and ventilation.
    const rumble = loop(brownNoise(length, random))
    const low = c.createBiquadFilter()
    low.type = 'lowpass'
    low.frequency.value = 300
    const rumbleGain = c.createGain()
    rumbleGain.gain.value = 0.6
    rumble.connect(low)
    low.connect(rumbleGain)
    rumbleGain.connect(master)
    rumble.start()
    return true
  }

  // A browser may refuse to resume or suspend (e.g. a closed context); the drill carries on.
  const quietly = (p: Promise<void> | undefined) => void p?.catch(() => undefined)

  return {
    get level() {
      return level
    },
    setLevel(next) {
      level = next
      if (ctx && master) master.gain.setTargetAtTime(noiseGain(level), ctx.currentTime, LEVEL_RAMP)
    },
    play() {
      if (stopped || !setup() || !ctx) return
      quietly(ctx.resume())
    },
    pause() {
      if (stopped || !ctx) return
      quietly(ctx.suspend())
    },
    stop() {
      if (stopped) return
      stopped = true
      if (ctx) quietly(ctx.close())
    },
  }
}
