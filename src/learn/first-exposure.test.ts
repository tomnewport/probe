// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import type { AudioClip } from '../content/schema'
import { createAudioPlayer, createPracticeSpeech, isClipAvailable, renderMultipleChoice, speakGerman, type SpeechLike } from './first-exposure'

const clip: AudioClip = { id: 'audio.vocab.pfoertner', file: 'audio/vocab/pfoertner.mp3', source: 'tts' }

describe('createAudioPlayer', () => {
  it("plays the word's clip from the content folder under the app base", async () => {
    const playUrl = vi.fn(() => Promise.resolve())
    const speak = vi.fn()
    const play = createAudioPlayer({ clips: [clip], base: '/probe/', playUrl, speak })
    play({ audioId: clip.id, text: 'der Pförtner' })
    await Promise.resolve()
    expect(playUrl).toHaveBeenCalledWith('/probe/content/audio/vocab/pfoertner.mp3')
    expect(speak).not.toHaveBeenCalled()
  })

  it('speaks the word when it has no clip', () => {
    const playUrl = vi.fn(() => Promise.resolve())
    const speak = vi.fn()
    const play = createAudioPlayer({ clips: [clip], base: '/', playUrl, speak })
    play({ text: 'die Probebühne' })
    play({ audioId: 'audio.missing', text: 'proben' })
    expect(playUrl).not.toHaveBeenCalled()
    expect(speak.mock.calls).toEqual([['die Probebühne'], ['proben']])
  })

  it("speaks the word when the clip can't be played", async () => {
    const speak = vi.fn()
    const play = createAudioPlayer({ clips: [clip], base: '/', playUrl: () => Promise.reject(new Error('offline')), speak })
    play({ audioId: clip.id, text: 'der Pförtner' })
    await vi.waitFor(() => expect(speak).toHaveBeenCalledWith('der Pförtner'))
  })

  it("speaks the word without requesting its clip when the clip isn't available (offline, not cached)", async () => {
    const playUrl = vi.fn(() => Promise.resolve())
    const speak = vi.fn()
    const isAvailable = vi.fn(() => Promise.resolve(false))
    const play = createAudioPlayer({ clips: [clip], base: '/probe/', playUrl, speak, isAvailable })
    await play({ audioId: clip.id, text: 'der Pförtner' })
    expect(isAvailable).toHaveBeenCalledWith('/probe/content/audio/vocab/pfoertner.mp3')
    expect(playUrl).not.toHaveBeenCalled()
    expect(speak).toHaveBeenCalledWith('der Pförtner')
  })

  it('plays the clip when it is available (offline, cached)', async () => {
    const playUrl = vi.fn(() => Promise.resolve())
    const speak = vi.fn()
    const play = createAudioPlayer({ clips: [clip], base: '/', playUrl, speak, isAvailable: () => Promise.resolve(true) })
    await play({ audioId: clip.id, text: 'der Pförtner' })
    expect(playUrl).toHaveBeenCalledWith('/content/audio/vocab/pfoertner.mp3')
    expect(speak).not.toHaveBeenCalled()
  })

  it('neither plays nor speaks a word superseded while its clip was being checked', async () => {
    const playUrl = vi.fn(() => Promise.resolve())
    const speak = vi.fn()
    let answer: (ok: boolean) => void = () => {}
    const play = createAudioPlayer({
      clips: [clip],
      base: '/',
      playUrl,
      speak,
      isAvailable: () => new Promise<boolean>((resolve) => (answer = resolve)),
    })
    const first = play({ audioId: clip.id, text: 'der Pförtner' })
    const check = answer
    await play({ text: 'proben' })
    check(true)
    await first
    expect(playUrl).not.toHaveBeenCalled()
    expect(speak.mock.calls).toEqual([['proben']])
  })

  it('calls onPlayed with the clip URL once the clip has played', async () => {
    const onPlayed = vi.fn()
    const play = createAudioPlayer({ clips: [clip], base: '/probe/', playUrl: () => Promise.resolve(), speak: vi.fn(), onPlayed })
    await play({ audioId: clip.id, text: 'der Pförtner' })
    expect(onPlayed).toHaveBeenCalledWith('/probe/content/audio/vocab/pfoertner.mp3')
  })

  it("doesn't call onPlayed when the clip can't be played or there is no clip", async () => {
    const onPlayed = vi.fn()
    const speak = vi.fn()
    const play = createAudioPlayer({ clips: [clip], base: '/', playUrl: () => Promise.reject(new Error('offline')), speak, onPlayed })
    await play({ audioId: clip.id, text: 'der Pförtner' })
    await play({ text: 'proben' })
    expect(speak.mock.calls).toEqual([['der Pförtner'], ['proben']])
    expect(onPlayed).not.toHaveBeenCalled()
  })

  it('stops the previous clip or speech before playing the next word', async () => {
    const log: string[] = []
    const play = createAudioPlayer({
      clips: [clip],
      base: '/',
      playUrl: (url) => {
        log.push(`play ${url}`)
        return Promise.resolve()
      },
      speak: (text) => {
        log.push(`speak ${text}`)
      },
      stop: () => log.push('stop'),
    })
    play({ audioId: clip.id, text: 'der Pförtner' })
    play({ audioId: clip.id, text: 'der Pförtner' })
    play({ text: 'proben' })
    await Promise.resolve()
    expect(log).toEqual([
      'stop',
      'play /content/audio/vocab/pfoertner.mp3',
      'stop',
      'play /content/audio/vocab/pfoertner.mp3',
      'stop',
      'speak proben',
    ])
  })

  it('does not speak a word whose clip was stopped by a newer word', async () => {
    const speak = vi.fn()
    const rejects: ((e: Error) => void)[] = []
    const play = createAudioPlayer({
      clips: [clip],
      base: '/',
      playUrl: () => new Promise<void>((_, reject) => rejects.push(reject)),
      speak,
      stop: () => {},
    })
    play({ audioId: clip.id, text: 'der Pförtner' })
    play({ audioId: clip.id, text: 'die Probebühne' })
    // The first clip is aborted by the second; only the second falls back to speech.
    rejects[0](new Error('aborted'))
    rejects[1](new Error('offline'))
    await vi.waitFor(() => expect(speak).toHaveBeenCalledTimes(1))
    expect(speak).toHaveBeenCalledWith('die Probebühne')
  })

  it('stops what is playing on stop(), settling its promise without falling back to speech', async () => {
    const speak = vi.fn()
    const stop = vi.fn()
    const rejects: ((e: Error) => void)[] = []
    const play = createAudioPlayer({
      clips: [clip],
      base: '/',
      playUrl: () => new Promise<void>((_, reject) => rejects.push(reject)),
      speak,
      stop,
    })
    const playing = play({ audioId: clip.id, text: 'der Pförtner' })
    play.stop()
    expect(stop).toHaveBeenCalledTimes(2)
    await expect(playing).resolves.toBeUndefined()
    rejects[0](new Error('aborted'))
    await Promise.resolve()
    expect(speak).not.toHaveBeenCalled()
  })

  it('by default pauses the previous audio element and cancels speech', async () => {
    const played: FakeAudio[] = []
    class FakeAudio extends EventTarget {
      paused = false
      constructor(public src: string) {
        super()
        played.push(this)
      }
      play() {
        return Promise.resolve()
      }
      pause() {
        this.paused = true
      }
    }
    const cancel = vi.fn()
    vi.stubGlobal('Audio', FakeAudio)
    vi.stubGlobal('speechSynthesis', { cancel, speak: () => {} })
    try {
      const play = createAudioPlayer({ clips: [clip], base: '/', speak: () => {} })
      play({ audioId: clip.id, text: 'der Pförtner' })
      expect(cancel).toHaveBeenCalledTimes(1)
      play({ audioId: clip.id, text: 'der Pförtner' })
      expect(played.map((a) => a.paused)).toEqual([true, false])
      expect(cancel).toHaveBeenCalledTimes(2)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('isClipAvailable', () => {
  const url = '/content/audio/vocab/pfoertner.mp3'
  const storage = (cached: string[]) => {
    const open = vi.fn(() => Promise.resolve({ match: (u: string) => Promise.resolve(cached.includes(u) ? new Response('') : undefined) }))
    return { open } as unknown as Pick<CacheStorage, 'open'> & { open: typeof open }
  }

  it('is available whenever the app is online, without checking the cache', () => {
    const caches = storage([])
    expect(isClipAvailable(url, true, caches)).toBe(true)
    expect(caches.open).not.toHaveBeenCalled()
  })

  it('is available offline only when the clip is in the audio cache', async () => {
    await expect(isClipAvailable(url, false, storage([url]))).resolves.toBe(true)
    await expect(isClipAvailable(url, false, storage([]))).resolves.toBe(false)
  })

  it('is unavailable offline without Cache Storage, or when the cache cannot be opened', async () => {
    expect(isClipAvailable(url, false, undefined)).toBe(false)
    const broken = { open: () => Promise.reject(new Error('denied')) } as unknown as Pick<CacheStorage, 'open'>
    await expect(isClipAvailable(url, false, broken)).resolves.toBe(false)
  })

  it('opens the app audio cache', async () => {
    const caches = storage([url])
    await isClipAvailable(url, false, caches)
    expect(caches.open).toHaveBeenCalledWith('probe-audio')
  })
})

describe('createAudioPlayer: end of playback', () => {
  it('resolves when the clip has finished playing', async () => {
    let finish!: () => void
    const play = createAudioPlayer({
      clips: [clip],
      base: '/',
      playUrl: () => new Promise<void>((resolve) => (finish = resolve)),
      speak: () => {},
      stop: () => {},
    })
    let ended = false
    void play({ audioId: clip.id, text: 'der Pförtner' })!.then(() => (ended = true))
    await Promise.resolve()
    expect(ended).toBe(false)
    finish()
    await vi.waitFor(() => expect(ended).toBe(true))
  })

  it('resolves when the fallback speech has finished', async () => {
    let finish!: () => void
    const play = createAudioPlayer({
      clips: [],
      base: '/',
      speak: () => new Promise<void>((resolve) => (finish = resolve)),
      stop: () => {},
    })
    let ended = false
    void play({ text: 'proben' })!.then(() => (ended = true))
    await Promise.resolve()
    expect(ended).toBe(false)
    finish()
    await vi.waitFor(() => expect(ended).toBe(true))
  })

  it('resolves when a newer word stops it, without waiting for its clip', async () => {
    const play = createAudioPlayer({
      clips: [clip],
      base: '/',
      playUrl: () => new Promise<void>(() => {}),
      speak: () => {},
      stop: () => {},
    })
    const first = play({ audioId: clip.id, text: 'der Pförtner' })
    play({ audioId: clip.id, text: 'der Pförtner' })
    await expect(first).resolves.toBeUndefined()
  })

  it("by default resolves when the audio element's clip ends", async () => {
    class FakeAudio extends EventTarget {
      constructor(public src: string) {
        super()
        created.push(this)
      }
      play() {
        return Promise.resolve()
      }
      pause() {}
    }
    const created: FakeAudio[] = []
    vi.stubGlobal('Audio', FakeAudio)
    vi.stubGlobal('speechSynthesis', { cancel: () => {}, speak: () => {} })
    try {
      const play = createAudioPlayer({ clips: [clip], base: '/', speak: () => {} })
      let ended = false
      void play({ audioId: clip.id, text: 'der Pförtner' })!.then(() => (ended = true))
      await new Promise((r) => setTimeout(r, 0))
      expect(ended).toBe(false)
      created[0].dispatchEvent(new Event('ended'))
      await vi.waitFor(() => expect(ended).toBe(true))
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('by default falls back to speech without an unhandled rejection when the clip fails to load', async () => {
    class FakeAudio extends EventTarget {
      constructor(public src: string) {
        super()
        created.push(this)
      }
      play() {
        this.dispatchEvent(new Event('error'))
        return Promise.reject(new Error('NotSupportedError'))
      }
      pause() {}
    }
    const created: FakeAudio[] = []
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', onUnhandled)
    vi.stubGlobal('Audio', FakeAudio)
    vi.stubGlobal('speechSynthesis', { cancel: () => {}, speak: () => {} })
    try {
      const speak = vi.fn()
      const play = createAudioPlayer({ clips: [clip], base: '/', speak })
      await play({ audioId: clip.id, text: 'der Pförtner' })
      await new Promise((r) => setTimeout(r, 10))
      expect(created).toHaveLength(1)
      expect(speak).toHaveBeenCalledWith('der Pförtner')
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', onUnhandled)
      vi.unstubAllGlobals()
    }
  })
})

describe('speakGerman', () => {
  it('speaks in German, cancelling anything still being said', () => {
    const synth: SpeechLike & { said: SpeechSynthesisUtterance[] } = {
      said: [],
      cancel: vi.fn(),
      speak(u) {
        this.said.push(u)
      },
    }
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        lang = ''
        constructor(public text: string) {}
      },
    )
    try {
      speakGerman('der Pförtner', synth)
      expect(synth.cancel).toHaveBeenCalled()
      expect(synth.said.map((u) => [u.text, u.lang])).toEqual([['der Pförtner', 'de-DE']])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('resolves when the speech ends', async () => {
    const said: { onend?: () => void }[] = []
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        lang = ''
        constructor(public text: string) {}
      },
    )
    try {
      let ended = false
      const done = speakGerman('der Pförtner', { cancel: () => {}, speak: (u) => said.push(u as never) })
      void done.then(() => (ended = true))
      await Promise.resolve()
      expect(ended).toBe(false)
      said[0].onend?.()
      await done
      expect(ended).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('does nothing without speech synthesis', () => {
    expect(() => speakGerman('der Pförtner', undefined)).not.toThrow()
  })
})

describe('createPracticeSpeech', () => {
  it('cycles through distinct German voices, keeps replays stable, and skips online voices offline', async () => {
    const voice = (name: string, lang: string, localService: boolean): SpeechSynthesisVoice => ({
      name, lang, localService, default: false, voiceURI: name,
    })
    const german = voice('German', 'de-DE', true)
    const austrian = voice('Austrian German', 'de-AT', false)
    const english = voice('English', 'en-DE', true)
    const voices = [english, german, german, austrian]
    const said: [string, string | undefined][] = []
    const synth: SpeechLike = {
      cancel() {},
      getVoices: () => voices,
      speak(utterance) {
        said.push([utterance.lang, utterance.voice?.name])
        const finish = utterance.onend as () => void
        finish()
      },
    }
    vi.stubGlobal('SpeechSynthesisUtterance', class {})
    const connection = { onLine: true }
    vi.stubGlobal('navigator', connection)
    try {
      const speak = createPracticeSpeech(synth)
      await speak('Guten Morgen.')
      await speak('Guten Morgen.')
      await speak('Die Probe beginnt.')
      await speak('Bis später.')
      await speak('Danke.')
      connection.onLine = false
      await speak('Danke.')
      voices.length = 0
      await speak('Auf Wiedersehen.')
      voices.push(german, austrian)
      connection.onLine = true
      await speak('Auf Wiedersehen.')
      await speak('Bis morgen.')
      expect(said).toEqual([
        ['de-DE', german.name],
        ['de-DE', german.name],
        ['de-AT', austrian.name],
        ['de-DE', german.name],
        ['de-AT', austrian.name],
        ['de-DE', german.name],
        ['de-DE', undefined],
        ['de-DE', undefined],
        ['de-DE', german.name],
      ])
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('renderMultipleChoice', () => {
  it('reports the first choice only, with its response time', () => {
    const container = document.createElement('div')
    const results: unknown[] = []
    let t = 100
    const { buttons } = renderMultipleChoice(container, {
      options: ['loud', 'to rehearse'],
      answer: 'to rehearse',
      label: 'Choose the English',
      lang: 'en',
      onResult: (r) => results.push(r),
      now: () => t,
    })
    expect(buttons.map((b) => [b.textContent, b.lang, b.type])).toEqual([
      ['loud', 'en', 'button'],
      ['to rehearse', 'en', 'button'],
    ])
    t = 1600
    buttons[1].click()
    buttons[0].click()
    expect(results).toEqual([{ outcome: 'correct', input: 'to rehearse', answer: 'to rehearse', responseMs: 1500 }])
    expect(buttons.every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true)
    expect(buttons[1].dataset.chosen).toBe('true')
  })

  it('keeps the revealed answer and the wrong pick at full opacity, without a focus-like outline, while the other options fade', () => {
    const style = document.createElement('style')
    // Read from disk: Vitest turns CSS imports into empty modules.
    style.textContent = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../style.css'), 'utf8')
    document.head.append(style)
    const container = document.createElement('div')
    document.body.append(container)
    try {
      const { buttons } = renderMultipleChoice(container, {
        options: ['loud', 'to rehearse', 'quiet'],
        answer: 'to rehearse',
        label: 'Choose the English',
        onResult: () => {},
      })
      buttons[0].click()
      // The wrong pick stays at full strength so its red text and border keep AA contrast.
      expect(getComputedStyle(buttons[0]).opacity).toBe('1')
      expect(getComputedStyle(buttons[1]).opacity).toBe('1')
      expect(getComputedStyle(buttons[2]).opacity).toBe('0.6')
      // The answer must not look like the focus ring: no outline, marked by border and weight instead.
      const answer = getComputedStyle(buttons[1])
      expect(answer.outlineStyle === '' || answer.outlineStyle === 'none').toBe(true)
      expect(answer.borderTopWidth).toBe('3px')
      expect(answer.fontWeight).toBe('700')
      expect(getComputedStyle(buttons[0]).borderTopWidth).toBe('1px')
    } finally {
      style.remove()
      container.remove()
    }
  })

  it('needs the answer among the options', () => {
    expect(() =>
      renderMultipleChoice(document.createElement('div'), { options: ['loud'], answer: 'quiet', label: 'x', onResult: () => {} }),
    ).toThrow()
  })
})
