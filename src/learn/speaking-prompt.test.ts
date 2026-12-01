// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AudioClip } from '../content/schema'
import { createPromptPlayer, type PlayPrompt, type Recorder } from './conversation'
import { renderSpeakingPrompt, type SpeakingAnswer, type SpeakingItem, type SpeakingPromptOptions } from './speaking-prompt'

const item: SpeakingItem = {
  id: 'vocab.pfoertner',
  prompt: 'the porter',
  model: { text: 'der Pförtner', audioId: 'audio.pfoertner' },
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

/** A recorder that records `recording`, or fails to start if `failStart` is set. */
function fakeRecorder(recording = new Blob(['mine'], { type: 'audio/webm' }), failStart = false) {
  const start = vi.fn(() => (failStart ? Promise.reject(new Error('denied')) : Promise.resolve()))
  const stop = vi.fn(() => Promise.resolve(recording))
  return { recorder: { start, stop } satisfies Recorder, start, stop, recording }
}

function fakePlayer() {
  const played: { audioId?: string; text: string }[] = []
  const stop = vi.fn()
  const play: PlayPrompt = Object.assign(
    (p: { audioId?: string; text: string }) => {
      played.push(p)
      return Promise.resolve()
    },
    { stop },
  )
  return { play, played, stop }
}

describe('renderSpeakingPrompt', () => {
  let container: HTMLElement
  let answers: SpeakingAnswer[]
  let player: ReturnType<typeof fakePlayer>
  let revoked: string[]

  beforeEach(() => {
    document.body.replaceChildren()
    container = document.createElement('div')
    document.body.append(container)
    answers = []
    revoked = []
    player = fakePlayer()
  })

  const render = (extra: Partial<SpeakingPromptOptions> = {}) =>
    renderSpeakingPrompt(container, {
      item,
      playModel: player.play,
      onAnswer: (a) => answers.push(a),
      objectUrl: () => 'blob:mine',
      revokeObjectUrl: (url) => revoked.push(url),
      ...extra,
    })

  const q = <T extends Element = HTMLElement>(selector: string) => container.querySelector<T>(selector)
  const qa = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)]
  const grade = (label: string) => qa('.speaking-grade').find((b) => b.textContent === label)!.click()
  const recordAndStop = async () => {
    q('.speaking-record')!.click()
    await flush()
    q('.speaking-record')!.click()
    await flush()
  }

  it('shows the prompt with Record, and not the model answer yet', () => {
    const { recorder } = fakeRecorder()
    render({ recorder })
    expect(q('.speaking-prompt')!.textContent).toBe('the porter')
    expect(q('.speaking-prompt')!.lang).toBe('en')
    expect(q('.speaking-record')!.textContent).toBe('Record')
    expect(container.textContent).not.toContain('der Pförtner')
    expect(container.querySelector('[data-phase="record"]')).not.toBeNull()
  })

  it('uses the given prompt language', () => {
    render({ item: { ...item, prompt: 'Zu wem möchten Sie?', promptLang: 'de' }, recorder: fakeRecorder().recorder })
    expect(q('.speaking-prompt')!.lang).toBe('de')
  })

  it('records with the recorder: Record starts, Stop ends it', async () => {
    const { recorder, start, stop } = fakeRecorder()
    render({ recorder })
    q('.speaking-record')!.click()
    await flush()
    expect(start).toHaveBeenCalledOnce()
    expect(q('.speaking-record')!.textContent).toBe('Stop')
    expect(q('.speaking-record')!.getAttribute('aria-pressed')).toBe('true')
    expect(q('.speaking-status')!.textContent).toBe('Recording…')
    q('.speaking-record')!.click()
    await flush()
    expect(stop).toHaveBeenCalledOnce()
  })

  it('ignores Record while the microphone is starting', async () => {
    const { recorder, start } = fakeRecorder()
    render({ recorder })
    q('.speaking-record')!.click()
    q('.speaking-record')!.click()
    await flush()
    expect(start).toHaveBeenCalledOnce()
  })

  it('ignores Stop while the recording is stopping', async () => {
    const { recorder, start, stop } = fakeRecorder()
    render({ recorder })
    q('.speaking-record')!.click()
    await flush()
    q('.speaking-record')!.click()
    q('.speaking-record')!.click()
    await flush()
    expect(start).toHaveBeenCalledOnce()
    expect(stop).toHaveBeenCalledOnce()
    expect(q('.speaking-your-audio')).not.toBeNull()
  })

  it('plays back my recording and offers the model next to it', async () => {
    const { recorder, recording } = fakeRecorder()
    const objectUrl = vi.fn(() => 'blob:mine')
    render({ recorder, objectUrl })
    await recordAndStop()
    expect(objectUrl).toHaveBeenCalledWith(recording)
    const audio = q<HTMLAudioElement>('.speaking-your-audio')!
    expect(audio.getAttribute('src')).toBe('blob:mine')
    expect(audio.controls).toBe(true)
    expect(q('.speaking-model-text')!.textContent).toBe('der Pförtner')
    expect(q('.speaking-model-text')!.lang).toBe('de')
    expect(q('.speaking-prompt')!.textContent).toBe('the porter')
    // Focus moves to the start of the comparison, so a screen reader reads on through it.
    expect(document.activeElement).toBe(q('.speaking-yours'))
  })

  it("plays the model's recording, stopping an earlier play first", async () => {
    render({ recorder: fakeRecorder().recorder })
    await recordAndStop()
    q('.speaking-play-model')!.click()
    q('.speaking-play-model')!.click()
    expect(player.played).toEqual([
      { audioId: 'audio.pfoertner', text: 'der Pförtner' },
      { audioId: 'audio.pfoertner', text: 'der Pförtner' },
    ])
    expect(player.stop).toHaveBeenCalledTimes(2)
  })

  it('self-grades Wrong or Good enough, once', async () => {
    const { recorder, recording } = fakeRecorder()
    render({ recorder })
    await recordAndStop()
    expect(qa('.speaking-grade').map((b) => b.textContent)).toEqual(['Wrong', 'Good enough'])
    grade('Good enough')
    grade('Wrong')
    expect(answers).toEqual([{ item, grade: 'good-enough', recording }])
    expect(q('[data-grade="good-enough"]')!.dataset.chosen).toBe('true')
    expect(q('[data-grade="wrong"]')!.getAttribute('aria-disabled')).toBe('true')
    expect(container.querySelector('[data-phase="done"]')).not.toBeNull()
  })

  it('reports Wrong', async () => {
    render({ recorder: fakeRecorder().recorder })
    await recordAndStop()
    grade('Wrong')
    expect(answers.map((a) => a.grade)).toEqual(['wrong'])
  })

  it('marks the chosen grade in bold, not struck through like a wrong multiple-choice pick', async () => {
    const style = document.createElement('style')
    // Read from disk: Vitest turns CSS imports into empty modules.
    style.textContent = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../style.css'), 'utf8')
    document.head.append(style)
    try {
      render({ recorder: fakeRecorder().recorder })
      await recordAndStop()
      grade('Good enough')
      const chosen = getComputedStyle(q('[data-grade="good-enough"]')!)
      expect(chosen.textDecorationLine || chosen.textDecoration).not.toContain('line-through')
      expect(chosen.fontWeight).toBe('700')
      expect(chosen.borderTopWidth).toBe('3px')
      expect(chosen.opacity).toBe('1')
      expect(getComputedStyle(q('[data-grade="wrong"]')!).opacity).toBe('0.6')
    } finally {
      style.remove()
    }
  })

  it("compares without a recording when the browser can't record", () => {
    render()
    expect(q('.speaking-record')).toBeNull()
    expect(q('.speaking-status')!.textContent).toContain("can't record")
    q('.speaking-compare')!.click()
    expect(q('.speaking-your-audio')).toBeNull()
    expect(q('.speaking-model-text')!.textContent).toBe('der Pförtner')
    expect(document.activeElement).toBe(q('.speaking-model'))
    grade('Wrong')
    expect(answers).toEqual([{ item, grade: 'wrong' }])
  })

  it("offers to compare without a recording when the microphone can't be used", async () => {
    render({ recorder: fakeRecorder(undefined, true).recorder })
    q('.speaking-record')!.click()
    await flush()
    expect(q('.speaking-status')!.textContent).toContain("Can't use the microphone")
    expect(q('.speaking-record')!.textContent).toBe('Record')
    q('.speaking-compare')!.click()
    expect(q('.speaking-model-text')).not.toBeNull()
  })

  it('dispose releases the microphone, stops the model and revokes the recording', async () => {
    const { recorder, stop } = fakeRecorder()
    const recording = render({ recorder })
    q('.speaking-record')!.click()
    await flush()
    recording.dispose()
    expect(stop).toHaveBeenCalledOnce()
    expect(player.stop).toHaveBeenCalled()

    container.replaceChildren()
    const after = render({ recorder: fakeRecorder().recorder })
    await recordAndStop()
    after.dispose()
    expect(revoked).toEqual(['blob:mine'])
  })

  it('releases the microphone if disposed while it was starting', async () => {
    const { recorder, stop } = fakeRecorder()
    const prompt = render({ recorder })
    q('.speaking-record')!.click()
    prompt.dispose()
    await flush()
    expect(stop).toHaveBeenCalledOnce()
    expect(q('.speaking-your-audio')).toBeNull()
  })
})

describe('speaking prompt in airplane mode', () => {
  const clips: AudioClip[] = [{ id: 'audio.pfoertner', file: 'audio/ankommen/pfoertner.mp3', source: 'tts' }]

  afterEach(() => vi.unstubAllGlobals())

  it('records, plays back and grades with no network requests', async () => {
    const fetch = vi.fn(() => Promise.reject(new TypeError('offline')))
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('navigator', { ...navigator, onLine: false })
    document.body.replaceChildren()
    const container = document.createElement('div')
    document.body.append(container)
    // The clip comes from the downloaded audio pack, which the service worker serves offline.
    const playUrl = vi.fn(() => Promise.resolve())
    const speak = vi.fn(() => Promise.resolve())
    const answers: SpeakingAnswer[] = []
    renderSpeakingPrompt(container, {
      item,
      recorder: fakeRecorder().recorder,
      playModel: createPromptPlayer({ clips, base: '/probe/', playUrl, speak, stop: () => {} }),
      onAnswer: (a) => answers.push(a),
      objectUrl: () => 'blob:mine',
    })
    container.querySelector<HTMLElement>('.speaking-record')!.click()
    await flush()
    container.querySelector<HTMLElement>('.speaking-record')!.click()
    await flush()
    container.querySelector<HTMLElement>('.speaking-play-model')!.click()
    await flush()
    container.querySelector<HTMLElement>('[data-grade="good-enough"]')!.click()

    expect(playUrl).toHaveBeenCalledWith('/probe/content/audio/ankommen/pfoertner.mp3')
    expect(speak).not.toHaveBeenCalled()
    expect(answers.map((a) => a.grade)).toEqual(['good-enough'])
    expect(fetch).not.toHaveBeenCalled()
  })

  it("speaks the model answer when its clip isn't downloaded", async () => {
    document.body.replaceChildren()
    const container = document.createElement('div')
    document.body.append(container)
    const playUrl = vi.fn(() => Promise.reject(new Error('not cached')))
    const speak = vi.fn(() => Promise.resolve())
    renderSpeakingPrompt(container, {
      item,
      playModel: createPromptPlayer({ clips, base: '/probe/', playUrl, speak, stop: () => {} }),
    })
    container.querySelector<HTMLElement>('.speaking-compare')!.click()
    container.querySelector<HTMLElement>('.speaking-play-model')!.click()
    await flush()
    expect(speak).toHaveBeenCalledWith('der Pförtner')
  })
})
