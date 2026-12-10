// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AudioClip } from '../content/schema'
import { createPromptPlayer, type PlayPrompt, type Recorder } from './conversation'
import {
  loadSpeechNotice,
  renderSpeakingPrompt,
  SPEECH_NOTICE_SETTING,
  type SpeakingAnswer,
  type SpeakingItem,
  type SpeakingPromptOptions,
} from './speaking-prompt'
import { TranscriptionError, type Transcriber } from './speech-recognition'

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

/** A transcriber that hears `heard`, or fails with `fail` (at start or on stop). */
function fakeTranscriber(heard: string, fail?: { at: 'start' | 'stop'; code: string }) {
  const start = vi.fn(() =>
    fail?.at === 'start' ? Promise.reject(new TranscriptionError(fail.code)) : Promise.resolve(),
  )
  const stop = vi.fn(() =>
    fail?.at === 'stop' ? Promise.reject(new TranscriptionError(fail.code)) : Promise.resolve(heard),
  )
  const abort = vi.fn()
  return { transcriber: { start, stop, abort } satisfies Transcriber, start, stop, abort }
}

describe('speaking prompt with online transcription', () => {
  const sentence: SpeakingItem = {
    id: 'node.vorstellen',
    prompt: 'Introduce yourself as the new soprano.',
    model: { text: 'Ich bin die neue Sopranistin.', audioId: 'audio.vorstellen' },
    alternatives: ['Ich bin die neue Sängerin.'],
  }
  let container: HTMLElement
  let answers: SpeakingAnswer[]
  let player: ReturnType<typeof fakePlayer>
  const seen = { seen: true, dismiss: () => {} }

  beforeEach(() => {
    document.body.replaceChildren()
    container = document.createElement('div')
    document.body.append(container)
    answers = []
    player = fakePlayer()
  })

  const render = (extra: Partial<SpeakingPromptOptions> = {}) =>
    renderSpeakingPrompt(container, {
      item: sentence,
      playModel: player.play,
      onAnswer: (a) => answers.push(a),
      objectUrl: () => 'blob:mine',
      revokeObjectUrl: () => {},
      isOnline: () => true,
      speechNotice: seen,
      ...extra,
    })
  const q = <T extends Element = HTMLElement>(selector: string) => container.querySelector<T>(selector)
  const recordAndStop = async () => {
    q('.speaking-record')!.click()
    await flush()
    q('.speaking-record')!.click()
    await flush()
  }
  /** The text as shown, without what is only there for screen readers. */
  const shown = (el: Element) => {
    const copy = el.cloneNode(true) as Element
    copy.querySelectorAll('.visually-hidden').forEach((h) => h.remove())
    return copy.textContent
  }
  const marked = (selector: string) => [...container.querySelectorAll(`${selector} mark.speaking-diff`)].map(shown)

  it('transcribes while recording, and shows the transcript against the closest model answer', async () => {
    const rec = fakeRecorder()
    const tr = fakeTranscriber('ich bin der neue Sänger')
    render({ recorder: rec.recorder, transcriber: tr.transcriber })
    q('.speaking-record')!.click()
    await flush()
    expect(rec.start).toHaveBeenCalledOnce()
    expect(tr.start).toHaveBeenCalledOnce()
    expect(q('.speaking-status')!.textContent).toBe('Recording…')
    q('.speaking-record')!.click()
    await flush()

    expect(q('.speaking-your-audio')).not.toBeNull()
    expect(shown(q('.speaking-transcript-text')!)).toBe('ich bin der neue Sänger')
    expect(q('.speaking-transcript-text')!.lang).toBe('de')
    // "Sängerin" is closer than "Sopranistin", so that is the answer compared with.
    expect(q('.speaking-model')!.textContent).toContain('Closest model answer:')
    expect(shown(q('.speaking-model-text')!)).toBe('Ich bin die neue Sängerin.')
    expect(marked('.speaking-transcript-text')).toEqual(['der', 'Sänger'])
    expect(marked('.speaking-model-text')).toEqual(['die', 'Sängerin.'])
    // Screen readers are told which words differ, since most don't announce <mark>.
    expect(q('.speaking-transcript-text')!.textContent).toBe('ich bin der (different) neue Sänger (different)')
    expect(q('.speaking-model-text')!.textContent).toBe('Ich bin die (different) neue Sängerin. (different)')
    expect(q('.speaking-transcript-text mark .visually-hidden')!.textContent).toBe(' (different)')
    // English text inside the German paragraph, so it is read with English pronunciation.
    expect(q('.speaking-transcript-text mark .visually-hidden')!.lang).toBe('en')
  })

  it('shows the score and proposes Good enough from 0.8; one tap accepts it', async () => {
    render({ recorder: fakeRecorder().recorder, transcriber: fakeTranscriber('Ich bin die neue Sängerin').transcriber })
    await recordAndStop()
    expect(q('.speaking-score')!.textContent).toBe('Match: 100%. Proposed grade: Good enough.')
    expect(q('[data-grade="good-enough"]')!.dataset.proposed).toBe('true')
    expect(q('[data-grade="good-enough"]')!.getAttribute('aria-label')).toBe('Good enough (proposed)')
    expect(q('[data-grade="wrong"]')!.dataset.proposed).toBeUndefined()
    q('[data-grade="good-enough"]')!.click()
    expect(answers).toHaveLength(1)
    expect(answers[0]).toMatchObject({
      grade: 'good-enough',
      score: { transcript: 'Ich bin die neue Sängerin', closest: 'Ich bin die neue Sängerin.', similarity: 1, proposed: 'good-enough' },
    })
  })

  it('proposes Wrong below 0.8, and one tap overrides it', async () => {
    render({ recorder: fakeRecorder().recorder, transcriber: fakeTranscriber('Ich bin der neue Sopran').transcriber })
    await recordAndStop()
    expect(shown(q('.speaking-model-text')!)).toBe('Ich bin die neue Sopranistin.')
    expect(q('.speaking-model')!.textContent).toContain('Model answer:')
    expect(q('[data-grade="wrong"]')!.dataset.proposed).toBe('true')
    expect(q('.speaking-score')!.textContent).toBe('Match: 75%. Proposed grade: Wrong.')
    q('[data-grade="good-enough"]')!.click()
    q('[data-grade="wrong"]')!.click()
    expect(answers.map((a) => [a.grade, a.score?.proposed])).toEqual([['good-enough', 'wrong']])
  })

  it('plays the closest answer: its clip for the model answer, speech for an alternative', async () => {
    render({ recorder: fakeRecorder().recorder, transcriber: fakeTranscriber('ich bin die neue Sängerin').transcriber })
    await recordAndStop()
    q('.speaking-play-model')!.click()
    expect(player.played).toEqual([{ audioId: undefined, text: 'Ich bin die neue Sängerin.' }])

    container.replaceChildren()
    render({ recorder: fakeRecorder().recorder, transcriber: fakeTranscriber('ich bin die neue Sopranistin').transcriber })
    await recordAndStop()
    q('.speaking-play-model')!.click()
    expect(player.played[1]).toEqual({ audioId: 'audio.vorstellen', text: 'Ich bin die neue Sopranistin.' })
  })

  it('transcribes without a recorder where the browser can recognise speech but not record', async () => {
    const tr = fakeTranscriber('Ich bin die neue Sopranistin')
    render({ transcriber: tr.transcriber })
    q('.speaking-record')!.click()
    await flush()
    expect(q('.speaking-status')!.textContent).toBe('Listening…')
    q('.speaking-record')!.click()
    await flush()
    expect(q('.speaking-your-audio')).toBeNull()
    expect(shown(q('.speaking-transcript-text')!)).toBe('Ich bin die neue Sopranistin')
    q('[data-grade="good-enough"]')!.click()
    expect(answers[0]).not.toHaveProperty('recording')
  })

  it('falls back to the offline flow with no connection: no transcription, self-grade', async () => {
    const tr = fakeTranscriber('Ich bin die neue Sopranistin')
    render({ recorder: fakeRecorder().recorder, transcriber: tr.transcriber, isOnline: () => false, speechNotice: undefined })
    // No privacy note either: nothing will be sent.
    expect(q('.speaking-notice')).toBeNull()
    await recordAndStop()
    expect(tr.start).not.toHaveBeenCalled()
    expect(q('.speaking-transcript')).toBeNull()
    expect(q('.speaking-score')).toBeNull()
    expect(q('[data-proposed]')).toBeNull()
    expect(q('.speaking-grades legend')!.textContent).toBe('How did you do?')
    q('[data-grade="wrong"]')!.click()
    expect(answers[0]).not.toHaveProperty('score')
  })

  it('offline with no recorder, it is the compare-without flow', () => {
    render({ transcriber: fakeTranscriber('x').transcriber, isOnline: () => false })
    expect(q('.speaking-record')).toBeNull()
    expect(q('.speaking-compare')).not.toBeNull()
  })

  it('falls back to self-grading if the connection drops during recognition', async () => {
    render({ recorder: fakeRecorder().recorder, transcriber: fakeTranscriber('', { at: 'stop', code: 'network' }).transcriber })
    await recordAndStop()
    expect(q('.speaking-transcript-problem')!.textContent).toContain('No connection')
    expect(q('.speaking-your-audio')).not.toBeNull()
    expect(q('.speaking-score')).toBeNull()
    q('[data-grade="good-enough"]')!.click()
    expect(answers[0]).not.toHaveProperty('score')
  })

  it("falls back to self-grading when nothing was recognised", async () => {
    render({ recorder: fakeRecorder().recorder, transcriber: fakeTranscriber('').transcriber })
    await recordAndStop()
    expect(q('.speaking-transcript-problem')!.textContent).toContain("Couldn't make out any words")
    expect(q('.speaking-score')).toBeNull()
  })

  it("records without transcription if recognition can't start", async () => {
    const tr = fakeTranscriber('', { at: 'start', code: 'not-allowed' })
    render({ recorder: fakeRecorder().recorder, transcriber: tr.transcriber })
    await recordAndStop()
    expect(tr.stop).not.toHaveBeenCalled()
    expect(q('.speaking-transcript-problem')).toBeNull()
    expect(q('.speaking-your-audio')).not.toBeNull()
    expect(q('.speaking-grades legend')!.textContent).toBe('How did you do?')
  })

  it("stops listening if the microphone can't be used", async () => {
    const tr = fakeTranscriber('x')
    render({ recorder: fakeRecorder(undefined, true).recorder, transcriber: tr.transcriber })
    q('.speaking-record')!.click()
    await flush()
    expect(tr.abort).toHaveBeenCalledOnce()
    expect(q('.speaking-status')!.textContent).toContain("Can't use the microphone")
  })

  it('dispose releases the microphone and stops listening', async () => {
    const rec = fakeRecorder()
    const tr = fakeTranscriber('x')
    const prompt = render({ recorder: rec.recorder, transcriber: tr.transcriber })
    q('.speaking-record')!.click()
    await flush()
    prompt.dispose()
    expect(rec.stop).toHaveBeenCalledOnce()
    expect(tr.abort).toHaveBeenCalledOnce()
  })

  it('shows a one-time privacy note before first use; Got it dismisses it and shows Record', async () => {
    const dismiss = vi.fn()
    render({ recorder: fakeRecorder().recorder, transcriber: fakeTranscriber('x').transcriber, speechNotice: { seen: false, dismiss } })
    expect(q('.speaking-notice')!.textContent).toContain('Google (in Chrome) or Apple (in Safari)')
    expect(q('.speaking-record')).toBeNull()
    q('.speaking-notice-dismiss')!.click()
    expect(dismiss).toHaveBeenCalledOnce()
    expect(q('.speaking-notice')).toBeNull()
    expect(document.activeElement).toBe(q('.speaking-record'))

    container.replaceChildren()
    render({ recorder: fakeRecorder().recorder, transcriber: fakeTranscriber('x').transcriber, speechNotice: seen })
    expect(q('.speaking-notice')).toBeNull()
    expect(q('.speaking-record')).not.toBeNull()
  })

  it('does not transcribe without the note if the connection comes back after an offline render', async () => {
    let online = false
    const rec = fakeRecorder()
    const tr = fakeTranscriber('Ich bin die neue Sopranistin')
    render({ recorder: rec.recorder, transcriber: tr.transcriber, isOnline: () => online, speechNotice: { seen: false, dismiss: () => {} } })
    expect(q('.speaking-notice')).toBeNull()
    online = true
    await recordAndStop()
    expect(rec.start).toHaveBeenCalledOnce()
    expect(tr.start).not.toHaveBeenCalled()
    expect(q('.speaking-transcript')).toBeNull()
    expect(q('.speaking-score')).toBeNull()
  })

  it('transcribes once the note has been acknowledged', async () => {
    const tr = fakeTranscriber('Ich bin die neue Sopranistin')
    render({ recorder: fakeRecorder().recorder, transcriber: tr.transcriber, speechNotice: { seen: false, dismiss: () => {} } })
    q('.speaking-notice-dismiss')!.click()
    await recordAndStop()
    expect(tr.start).toHaveBeenCalledOnce()
    expect(q('.speaking-score')).not.toBeNull()
  })

  it('remembers the dismissed note in learner settings', async () => {
    const settings = new Map<string, unknown>()
    const repo = {
      getSetting: vi.fn(async (key: string) => settings.get(key) as never),
      setSetting: vi.fn(async (key: string, value: unknown) => {
        settings.set(key, value)
        return { id: key, updatedAt: 0, value } as never
      }),
    }
    const first = await loadSpeechNotice(repo)
    expect(first.seen).toBe(false)
    first.dismiss()
    expect(first.seen).toBe(true)
    await flush()
    expect(settings.get(SPEECH_NOTICE_SETTING)).toBe(true)
    expect((await loadSpeechNotice(repo)).seen).toBe(true)
  })
})
