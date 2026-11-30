/**
 * First exposure to a new word: the learner hears it and picks its meaning from a few
 * options, once, before it is asked as a typed flashcard. Used by the flashcard lesson.
 */
import type { AudioClip } from '../content/schema'
import { contentUrl } from '../content/packs'
import type { TypedAnswerResult } from './typed-answer'

/** Plays a German word: its recorded or generated clip if it has one, otherwise `text`. */
export type PlayAudio = (word: { audioId?: string; text: string }) => void

/** The parts of `speechSynthesis` used here, injectable for tests. */
export interface SpeechLike {
  cancel(): void
  speak(utterance: SpeechSynthesisUtterance): void
}

/**
 * Speaks German text with the browser's speech synthesis, for words without an audio clip.
 * Does nothing where speech synthesis is unavailable.
 */
export function speakGerman(text: string, synth: SpeechLike | undefined = globalThis.speechSynthesis): void {
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = 'de-DE'
  synth.cancel()
  synth.speak(utterance)
}

export interface AudioPlayerOptions {
  /** The bundle's audio clips. */
  clips: readonly AudioClip[]
  /** App base URL (`import.meta.env.BASE_URL`). */
  base: string
  /** Plays a URL; defaults to an `<audio>` element. Rejects if it can't play. */
  playUrl?: (url: string) => Promise<void>
  /** Fallback when there is no clip or it can't be played; defaults to `speakGerman`. */
  speak?: (text: string) => void
  /**
   * Stops whatever is still playing, called before each word so clips and speech don't
   * overlap. Defaults to pausing the last clip started by the default `playUrl` and
   * cancelling speech synthesis.
   */
  stop?: () => void
}

/**
 * A `PlayAudio` that plays the word's clip from the content folder (served from the
 * downloaded audio pack when offline), and falls back to speech synthesis when the word
 * has no clip or the clip can't be played (e.g. its pack isn't downloaded and the app is
 * offline).
 */
export function createAudioPlayer(opts: AudioPlayerOptions): PlayAudio {
  const clips = new Map(opts.clips.map((c) => [c.id, c]))
  let audio: HTMLAudioElement | undefined
  const playUrl =
    opts.playUrl ??
    ((url: string) => {
      audio = new Audio(url)
      return audio.play()
    })
  const speak = opts.speak ?? ((text: string) => speakGerman(text))
  const stop =
    opts.stop ??
    (() => {
      audio?.pause()
      audio = undefined
      globalThis.speechSynthesis?.cancel()
    })
  // Only the latest word may fall back to speech: a clip stopped by a newer word rejects.
  let latest = 0
  return ({ audioId, text }) => {
    const request = ++latest
    stop()
    const clip = audioId ? clips.get(audioId) : undefined
    if (!clip) {
      speak(text)
      return
    }
    playUrl(`${opts.base.replace(/\/?$/, '/')}${contentUrl(clip.file)}`).catch(() => {
      if (request === latest) speak(text)
    })
  }
}

export interface MultipleChoiceOptions {
  /** Options in the order shown; must include `answer`. */
  options: readonly string[]
  answer: string
  /** Visible label for the group of options. */
  label: string
  /** Language of the options. */
  lang?: string
  /** `correct` or `wrong`, with the chosen option as `input`. */
  onResult: (result: TypedAnswerResult) => void
  /** Clock, injectable for tests. */
  now?: () => number
}

export interface MultipleChoice {
  root: HTMLElement
  buttons: HTMLButtonElement[]
}

/**
 * Renders a group of option buttons. The first choice is final: it is reported, the
 * options stop responding, and after a wrong choice the right answer is shown.
 */
export function renderMultipleChoice(container: HTMLElement, opts: MultipleChoiceOptions): MultipleChoice {
  if (!opts.options.includes(opts.answer)) throw new Error('renderMultipleChoice needs the answer among its options')
  const now = opts.now ?? (() => performance.now())
  const started = now()

  const root = document.createElement('fieldset')
  root.className = 'multiple-choice'
  const legend = document.createElement('legend')
  legend.textContent = opts.label
  root.append(legend)

  const feedback = document.createElement('p')
  feedback.className = 'multiple-choice-feedback'
  feedback.setAttribute('role', 'status')

  let done = false
  const buttons = opts.options.map((option) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'multiple-choice-option'
    if (opts.lang) button.lang = opts.lang
    button.textContent = option
    button.addEventListener('click', () => {
      if (done) return
      done = true
      const correct = option === opts.answer
      for (const b of buttons) b.setAttribute('aria-disabled', 'true')
      button.dataset.chosen = 'true'
      buttons[opts.options.indexOf(opts.answer)].dataset.answer = 'true'
      root.dataset.outcome = correct ? 'correct' : 'wrong'
      if (correct) {
        feedback.textContent = 'Correct'
      } else {
        feedback.replaceChildren('Not quite. Answer: ')
        const shown = document.createElement('strong')
        if (opts.lang) shown.lang = opts.lang
        shown.textContent = opts.answer
        feedback.append(shown)
      }
      opts.onResult({
        outcome: correct ? 'correct' : 'wrong',
        input: option,
        answer: opts.answer,
        responseMs: now() - started,
      })
    })
    return button
  })

  root.append(...buttons, feedback)
  container.append(root)
  return { root, buttons }
}
