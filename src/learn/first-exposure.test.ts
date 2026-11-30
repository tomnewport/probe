// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import type { AudioClip } from '../content/schema'
import { createAudioPlayer, renderMultipleChoice, speakGerman, type SpeechLike } from './first-exposure'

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

  it('does nothing without speech synthesis', () => {
    expect(() => speakGerman('der Pförtner', undefined)).not.toThrow()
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

  it('needs the answer among the options', () => {
    expect(() =>
      renderMultipleChoice(document.createElement('div'), { options: ['loud'], answer: 'quiet', label: 'x', onResult: () => {} }),
    ).toThrow()
  })
})
