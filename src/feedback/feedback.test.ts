// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import type { SettingValue } from '../learner/repository'
import {
  HAPTICS_SETTING,
  REACTIONS_SETTING,
  SOUND_SETTING,
  bindFeedbackToggles,
  browserFeedbackEnvironment,
  createFeedback,
  createFeedbackSettings,
  loadFeedbackSettings,
  type FeedbackEnvironment,
  type FeedbackSettings,
} from './feedback'

class MemorySettings {
  failWrites = false
  constructor(public values: Record<string, SettingValue> = {}) {}
  async getSetting(key: string) {
    return this.values[key]
  }
  async setSetting(key: string, value: SettingValue) {
    if (this.failWrites) throw new Error('quota')
    this.values[key] = value
    return { id: key, value, updatedAt: 1 }
  }
}

function fakeAudio() {
  const oscillators: {
    frequency: { value: number }
    start: ReturnType<typeof vi.fn>
    stop: ReturnType<typeof vi.fn>
    onended: null | (() => void)
  }[] = []
  const close = vi.fn(async () => {})
  const ctx = {
    currentTime: 0,
    destination: {},
    close,
    createGain: () => ({
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    }),
    createOscillator: () => {
      const osc = { type: '', frequency: { value: 0 }, connect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null }
      oscillators.push(osc)
      return osc
    },
  }
  const create = vi.fn(() => ctx as unknown as ReturnType<NonNullable<FeedbackEnvironment['createAudioContext']>>)
  return { create, oscillators, close }
}

const ON: FeedbackSettings = { sound: true, haptics: true, reactions: true }
const OFF: FeedbackSettings = { sound: false, haptics: false, reactions: false }
/** Sound and haptics turned off, reactions left at their default. */
const QUIET: FeedbackSettings = { ...OFF, reactions: true }
const TONE = { frequencies: [440, 660], seconds: 0.3 }

describe('setting keys', () => {
  it('match the names in the learner repository', () => {
    expect(SOUND_SETTING).toBe('sound')
    expect(HAPTICS_SETTING).toBe('haptics')
    expect(REACTIONS_SETTING).toBe('reactions')
  })
})

describe('loadFeedbackSettings', () => {
  it('turns sound, haptics and character reactions on unless stored as false', async () => {
    expect(await loadFeedbackSettings(new MemorySettings({ reactions: false }))).toEqual({ ...ON, reactions: false })
    expect(await loadFeedbackSettings(new MemorySettings())).toEqual(ON)
    expect(await loadFeedbackSettings(new MemorySettings({ sound: false, haptics: true, reactions: true }))).toEqual({
      sound: false,
      haptics: true,
      reactions: true,
    })
    expect(await loadFeedbackSettings(new MemorySettings({ sound: true, haptics: false, reactions: true }))).toEqual({
      sound: true,
      haptics: false,
      reactions: true,
    })
  })
})

describe('createFeedback', () => {
  it('vibrates with the Vibration API where available', () => {
    const vibrate = vi.fn(() => true)
    createFeedback({ vibrate }, () => ON).vibrate([30, 50, 30])
    expect(vibrate).toHaveBeenCalledWith([30, 50, 30])
  })

  it('plays every frequency of a tone and closes the audio context when it ends', () => {
    const audio = fakeAudio()
    createFeedback({ createAudioContext: audio.create }, () => ON).sound(TONE)
    expect(audio.oscillators.map((o) => o.frequency.value)).toEqual([440, 660])
    expect(audio.oscillators.every((o) => o.start.mock.calls.length === 1 && o.stop.mock.calls.length === 1)).toBe(true)
    audio.oscillators[0].onended?.()
    expect(audio.close).not.toHaveBeenCalled()
    audio.oscillators[1].onended?.()
    expect(audio.close).toHaveBeenCalledTimes(1)
  })

  it('respects each toggle separately, reading it on every call', () => {
    const audio = fakeAudio()
    const vibrate = vi.fn(() => true)
    let settings = OFF
    const feedback = createFeedback({ createAudioContext: audio.create, vibrate }, () => settings)
    feedback.sound(TONE)
    feedback.vibrate([20])
    expect(audio.create).not.toHaveBeenCalled()
    expect(vibrate).not.toHaveBeenCalled()

    settings = { sound: false, haptics: true, reactions: false }
    feedback.sound(TONE)
    feedback.vibrate([20])
    expect(audio.create).not.toHaveBeenCalled()
    expect(vibrate).toHaveBeenCalledTimes(1)

    settings = { sound: true, haptics: false, reactions: false }
    feedback.sound(TONE)
    feedback.vibrate([20])
    expect(audio.create).toHaveBeenCalledTimes(1)
    expect(vibrate).toHaveBeenCalledTimes(1)
  })

  it('is a silent no-op without the APIs, and never throws', () => {
    const missing = createFeedback({}, () => ON)
    expect(() => (missing.sound(TONE), missing.vibrate([20]))).not.toThrow()
    const broken = createFeedback(
      {
        createAudioContext: () => {
          throw new Error('blocked')
        },
        vibrate: () => {
          throw new Error('blocked')
        },
      },
      () => ON,
    )
    expect(() => (broken.sound(TONE), broken.vibrate([20]))).not.toThrow()
  })
})

describe('browserFeedbackEnvironment', () => {
  it('calls navigator.vibrate with navigator as `this`', () => {
    const navigator = {
      vibrate: vi.fn(function (this: unknown, _pattern: number[]) {
        // The real method throws "Illegal invocation" when detached from navigator.
        if (this !== navigator) throw new TypeError('Illegal invocation')
        return true
      }),
    }
    const env = browserFeedbackEnvironment({ navigator } as unknown as Window)
    createFeedback(env, () => ON).vibrate([40])
    expect(navigator.vibrate).toHaveBeenCalledTimes(1)
    expect(navigator.vibrate.mock.contexts[0]).toBe(navigator)
    expect(navigator.vibrate).toHaveBeenCalledWith([40])
  })

  it('builds the audio context from window.AudioContext only when a sound plays', () => {
    const audio = fakeAudio()
    const AudioContext = vi.fn(function () {
      return audio.create()
    })
    const env = browserFeedbackEnvironment({ AudioContext, navigator: {} } as unknown as Window)
    expect(AudioContext).not.toHaveBeenCalled()
    createFeedback(env, () => ON).sound(TONE)
    expect(AudioContext).toHaveBeenCalledTimes(1)
  })

  it('leaves both fields undefined when the APIs are missing', () => {
    const env = browserFeedbackEnvironment({ navigator: {} } as unknown as Window)
    expect(env.createAudioContext).toBeUndefined()
    expect(env.vibrate).toBeUndefined()
  })
})

describe('createFeedbackSettings', () => {
  it('is all off until the stored values load, then follows them', async () => {
    const store = createFeedbackSettings(new MemorySettings({ haptics: false }))
    expect(store.get()).toEqual(OFF)
    await store.ready
    expect(store.get()).toEqual({ sound: true, haptics: false, reactions: true })
  })

  it('stores a change under the setting key and applies it at once', async () => {
    const repo = new MemorySettings()
    const store = createFeedbackSettings(repo)
    await store.set('sound', false)
    expect(repo.values).toEqual({ [SOUND_SETTING]: false })
    expect(store.get()).toEqual({ sound: false, haptics: true, reactions: true })
    await store.set('haptics', false)
    expect(repo.values).toEqual({ [SOUND_SETTING]: false, [HAPTICS_SETTING]: false })
    expect(store.get()).toEqual(QUIET)
  })

  it('still applies the change for the session when the write fails', async () => {
    const repo = new MemorySettings()
    const store = createFeedbackSettings(repo)
    await store.ready
    repo.failWrites = true
    await expect(store.set('sound', false)).rejects.toThrow()
    expect(store.get()).toEqual({ sound: false, haptics: true, reactions: true })
    expect(repo.values).toEqual({})
  })

  it('accepts a promise of the repository, as openLearnerRepository() returns', async () => {
    const repo = new MemorySettings({ sound: false })
    const store = createFeedbackSettings(Promise.resolve(repo))
    await store.ready
    expect(store.get()).toEqual({ sound: false, haptics: true, reactions: true })
    await store.set('sound', true)
    expect(repo.values[SOUND_SETTING]).toBe(true)
  })

  it('falls back to on when the settings cannot be read', async () => {
    const store = createFeedbackSettings({
      getSetting: async () => {
        throw new Error('blocked')
      },
      setSetting: async () => {
        throw new Error('blocked')
      },
    })
    await store.ready
    expect(store.get()).toEqual(ON)
  })

  it('can still be turned off when the settings can be neither read nor stored', async () => {
    const store = createFeedbackSettings({
      getSetting: async () => {
        throw new Error('blocked')
      },
      setSetting: async () => {
        throw new Error('blocked')
      },
    })
    await store.ready
    await expect(store.set('sound', false)).rejects.toThrow()
    await expect(store.set('haptics', false)).rejects.toThrow()
    expect(store.get()).toEqual(QUIET)
    const vibrate = vi.fn(() => true)
    const audio = fakeAudio()
    const feedback = createFeedback({ vibrate, createAudioContext: audio.create }, store.get)
    feedback.vibrate([20])
    feedback.sound(TONE)
    expect(vibrate).not.toHaveBeenCalled()
    expect(audio.create).not.toHaveBeenCalled()
  })
})

describe('bindFeedbackToggles', () => {
  const setup = (values: Record<string, SettingValue> = {}) => {
    const repo = new MemorySettings(values)
    const store = createFeedbackSettings(repo)
    const sound = document.createElement('input')
    const haptics = document.createElement('input')
    for (const input of [sound, haptics]) {
      input.type = 'checkbox'
      input.disabled = true
    }
    const onChange = vi.fn()
    const onError = vi.fn()
    return {
      repo,
      store,
      sound,
      haptics,
      onChange,
      onError,
      bound: bindFeedbackToggles({ sound, haptics }, store, { onChange, onError }),
    }
  }
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
  /** What a tap does: flip the box, then fire `change`. */
  const toggle = (input: HTMLInputElement) => {
    input.checked = !input.checked
    input.dispatchEvent(new Event('change'))
  }

  it('shows the stored values and enables the boxes once loaded', async () => {
    const { sound, haptics, bound } = setup({ sound: false })
    await bound
    expect(sound.checked).toBe(false)
    expect(haptics.checked).toBe(true)
    expect(sound.disabled).toBe(false)
    expect(haptics.disabled).toBe(false)
  })

  it('stores each change, and a feedback helper respects it straight away', async () => {
    const { repo, store, sound, haptics, bound } = setup()
    await bound
    const vibrate = vi.fn(() => true)
    const feedback = createFeedback({ vibrate }, store.get)

    toggle(haptics)
    await flush()
    expect(haptics.checked).toBe(false)
    expect(repo.values[HAPTICS_SETTING]).toBe(false)
    feedback.vibrate([20])
    expect(vibrate).not.toHaveBeenCalled()

    toggle(haptics)
    toggle(sound)
    await flush()
    expect(repo.values).toEqual({ [HAPTICS_SETTING]: true, [SOUND_SETTING]: false })
    feedback.vibrate([20])
    expect(vibrate).toHaveBeenCalledTimes(1)
  })

  it('keeps the learner\'s choice and reports when storing fails', async () => {
    const { repo, store, sound, onError, bound } = setup()
    await bound
    repo.failWrites = true
    toggle(sound)
    await flush()
    expect(sound.checked).toBe(false)
    expect(store.get().sound).toBe(false)
    expect(onError).toHaveBeenCalledWith('sound')
  })

  it('calls onChange before each store, so a status message can be cleared', async () => {
    const { repo, sound, onChange, onError, bound } = setup()
    await bound
    repo.failWrites = true
    toggle(sound)
    expect(onChange).toHaveBeenCalledWith('sound')
    expect(onError).not.toHaveBeenCalled()
    await flush()
    expect(onError).toHaveBeenCalledTimes(1)
    toggle(sound)
    expect(onChange).toHaveBeenCalledTimes(2)
    await flush()
    expect(onError).toHaveBeenCalledTimes(2)
    repo.failWrites = false
    toggle(sound)
    await flush()
    expect(onChange).toHaveBeenCalledTimes(3)
    expect(onError).toHaveBeenCalledTimes(2)
  })

  it('binds the Character reactions box (#117): on by default, stored when turned off', async () => {
    const repo = new MemorySettings()
    const store = createFeedbackSettings(repo)
    const reactions = document.createElement('input')
    reactions.type = 'checkbox'
    reactions.disabled = true
    await bindFeedbackToggles({ reactions }, store)
    expect(reactions.checked).toBe(true)
    expect(reactions.disabled).toBe(false)
    toggle(reactions)
    await flush()
    expect(repo.values[REACTIONS_SETTING]).toBe(false)
    expect(store.get().reactions).toBe(false)
    expect(store.get().sound).toBe(true)
  })
})
