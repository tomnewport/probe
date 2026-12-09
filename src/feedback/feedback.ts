/**
 * Haptics and sound: the one helper for vibration and short sounds, so rewards
 * behave the same everywhere and follow the learner's Sound and Haptics toggles
 * in Settings. The Character reactions toggle (#117) is stored alongside them.
 *
 * Callers use `Feedback` and never touch `navigator.vibrate` or Web Audio
 * directly. Each call is a silent no-op when its toggle is off or the browser
 * lacks the API, and never throws.
 */
import type { LearnerRepository } from '../learner/repository'

/** Setting keys for the toggles (see `Setting` in `src/learner/repository.ts`). */
export const SOUND_SETTING = 'sound'
export const HAPTICS_SETTING = 'haptics'
/** Character reactions during exercises (#117). */
export const REACTIONS_SETTING = 'reactions'

/** Whether sounds, vibration and character reactions are on. */
export interface FeedbackSettings {
  sound: boolean
  haptics: boolean
  reactions: boolean
}

export type FeedbackKind = keyof FeedbackSettings

const SETTING_KEY: Record<FeedbackKind, string> = { sound: SOUND_SETTING, haptics: HAPTICS_SETTING, reactions: REACTIONS_SETTING }

/** Reads the toggles. Each is on unless it has been stored as `false`. */
export async function loadFeedbackSettings(repo: Pick<LearnerRepository, 'getSetting'>): Promise<FeedbackSettings> {
  const [sound, haptics, reactions] = await Promise.all([
    repo.getSetting(SOUND_SETTING),
    repo.getSetting(HAPTICS_SETTING),
    repo.getSetting(REACTIONS_SETTING),
  ])
  return { sound: sound !== false, haptics: haptics !== false, reactions: reactions !== false }
}

/** The current toggles, shared by every `Feedback` and the Settings screen. */
export interface FeedbackSettingsStore {
  /** The toggles now. All are off until the stored values have loaded. */
  get(): FeedbackSettings
  /** Resolves once the stored values have loaded. */
  ready: Promise<void>
  /**
   * Turns one toggle on or off at once and stores it. The change applies for
   * this session even if storing it fails; the promise then rejects so the
   * caller can say it wasn't saved.
   */
  set(kind: FeedbackKind, on: boolean): Promise<void>
}

type SettingsRepository = Pick<LearnerRepository, 'getSetting' | 'setSetting'>

/** The toggles, read from and written to the learner repository (or a promise of it, as `openLearnerRepository()` returns). */
export function createFeedbackSettings(repository: SettingsRepository | Promise<SettingsRepository>): FeedbackSettingsStore {
  const repo = Promise.resolve(repository)
  // Nothing plays until the learner's choice is known, so a stored "off" is never overridden.
  let current: FeedbackSettings = { sound: false, haptics: false, reactions: false }
  const ready = repo.then(loadFeedbackSettings).then(
    (loaded) => {
      current = loaded
    },
    () => {
      // Unreadable storage: fall back to the defaults.
      current = { sound: true, haptics: true, reactions: true }
    },
  )
  return {
    get: () => current,
    ready,
    async set(kind, on) {
      await ready
      // Apply first: a learner who unticks Sound expects silence even if saving fails.
      current = { ...current, [kind]: on }
      await (await repo).setSetting(SETTING_KEY[kind], on)
    },
  }
}

type AudioContextLike = Pick<AudioContext, 'currentTime' | 'destination' | 'createOscillator' | 'createGain' | 'close'>

export interface FeedbackEnvironment {
  /** Creates an audio context, or is absent when Web Audio isn't available. */
  createAudioContext?: () => AudioContextLike
  /** `navigator.vibrate`, or absent when the Vibration API isn't available. */
  vibrate?: (pattern: number[]) => boolean
}

/** The browser's Web Audio and Vibration APIs, where they exist. */
export function browserFeedbackEnvironment(win: Window = window): FeedbackEnvironment {
  const Ctx = (win as Window & { AudioContext?: typeof AudioContext }).AudioContext
  const nav = win.navigator
  return {
    createAudioContext: Ctx ? () => new Ctx() : undefined,
    // Called through `nav`: a detached `vibrate` throws "Illegal invocation".
    vibrate: typeof nav?.vibrate === 'function' ? (pattern) => nav.vibrate(pattern) : undefined,
  }
}

/** A short sound: sine tones played together, fading in and out. */
export interface Tone {
  /** Frequencies in Hz, played at once (one for a beep, several for a chord). */
  frequencies: readonly number[]
  seconds: number
}

export interface Feedback {
  /** Vibrates with a pattern in ms (on, off, on, ...), if haptics are on and the device can. */
  vibrate(pattern: readonly number[]): void
  /** Plays a short tone, if sound is on and the browser can. */
  sound(tone: Tone): void
}

/** Peak gain: soft, so a reward never startles. */
const PEAK_GAIN = 0.15

/**
 * The helper. `settings` is read on every call, so a toggle changed in
 * Settings applies straight away to every caller.
 */
export function createFeedback(env: FeedbackEnvironment, settings: () => FeedbackSettings): Feedback {
  return {
    vibrate(pattern) {
      if (!settings().haptics || !env.vibrate) return
      try {
        env.vibrate([...pattern])
      } catch {
        // No vibration is better than a broken screen.
      }
    },
    sound({ frequencies, seconds }) {
      if (!settings().sound || !env.createAudioContext || frequencies.length === 0) return
      try {
        const ctx = env.createAudioContext()
        const start = ctx.currentTime
        const end = start + seconds
        const gain = ctx.createGain()
        gain.gain.setValueAtTime(0.0001, start)
        gain.gain.exponentialRampToValueAtTime(PEAK_GAIN, start + 0.02)
        gain.gain.exponentialRampToValueAtTime(0.0001, end)
        gain.connect(ctx.destination)
        let left = frequencies.length
        for (const hz of frequencies) {
          const osc = ctx.createOscillator()
          osc.type = 'sine'
          osc.frequency.value = hz
          osc.connect(gain)
          osc.onended = () => {
            if (--left === 0) void ctx.close()
          }
          osc.start(start)
          osc.stop(end)
        }
      } catch {
        // As above.
      }
    },
  }
}

/** Callbacks for `bindFeedbackToggles`, e.g. to update a status region. */
export interface FeedbackToggleCallbacks {
  /** A box was changed and its value is being stored (clear any earlier message here). */
  onChange?: (kind: FeedbackKind) => void
  /** Storing a change failed. The change still applies for this session. */
  onError?: (kind: FeedbackKind) => void
}

/**
 * Wires the Settings checkboxes to the store: they show the stored values and
 * are enabled once loaded (start them `disabled`), and each change applies at
 * once and is stored. If storing fails the box keeps the learner's choice and
 * `onError` is told.
 */
export async function bindFeedbackToggles(
  inputs: Partial<Record<FeedbackKind, HTMLInputElement>>,
  store: FeedbackSettingsStore,
  { onChange, onError }: FeedbackToggleCallbacks = {},
): Promise<void> {
  await store.ready
  const settings = store.get()
  for (const kind of Object.keys(inputs) as FeedbackKind[]) {
    const input = inputs[kind]
    if (!input) continue
    input.checked = settings[kind]
    input.disabled = false
    input.addEventListener('change', async () => {
      onChange?.(kind)
      try {
        await store.set(kind, input.checked)
      } catch {
        onError?.(kind)
      }
    })
  }
}
