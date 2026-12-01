/**
 * First exposure to a new word: the learner hears it and picks its meaning from a few
 * options, once, before it is asked as a typed flashcard. Used by the flashcard lesson.
 */
import type { AudioClip } from '../content/schema'
import { contentUrl } from '../content/packs'
import type { TypedAnswerResult } from './typed-answer'

/**
 * Plays a German word: its recorded or generated clip if it has one, otherwise `text`.
 * May return a promise that settles when playback has finished (or was stopped), for
 * callers that time from the end of the audio, such as the listening drill.
 */
export type PlayAudio = (word: { audioId?: string; text: string }) => void | Promise<void>

/** What `createAudioPlayer` returns: a `PlayAudio` that also stops whatever is playing. */
export type AudioPlayer = ((word: { audioId?: string; text: string }) => Promise<void>) & {
  /** Stops the clip or speech that is playing and settles its promise, without a fallback. */
  stop(): void
}

/** The parts of `speechSynthesis` used here, injectable for tests. */
export interface SpeechLike {
  cancel(): void
  speak(utterance: SpeechSynthesisUtterance): void
}

/**
 * Speaks German text with the browser's speech synthesis, for words without an audio clip.
 * Resolves when the speech ends (or fails); does nothing and resolves straight away where
 * speech synthesis is unavailable.
 */
export function speakGerman(text: string, synth: SpeechLike | undefined = globalThis.speechSynthesis): Promise<void> {
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return Promise.resolve()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = 'de-DE'
  const ended = new Promise<void>((resolve) => {
    utterance.onend = () => resolve()
    utterance.onerror = () => resolve()
  })
  synth.cancel()
  synth.speak(utterance)
  return ended
}

export interface AudioPlayerOptions {
  /** The bundle's audio clips. */
  clips: readonly AudioClip[]
  /** App base URL (`import.meta.env.BASE_URL`). */
  base: string
  /**
   * Plays a URL; defaults to an `<audio>` element. Resolves when playback ends or is paused;
   * rejects if it can't play.
   */
  playUrl?: (url: string) => Promise<void>
  /**
   * Fallback when there is no clip or it can't be played; defaults to `speakGerman`. May
   * return a promise that resolves when the speech ends.
   */
  speak?: (text: string) => void | Promise<void>
  /**
   * Stops whatever is still playing, called before each word so clips and speech don't
   * overlap. Defaults to pausing the last clip started by the default `playUrl` and
   * cancelling speech synthesis.
   */
  stop?: () => void
  /**
   * Called with a clip's URL after it has played (not when it failed and fell back to
   * speech), e.g. to keep a copy of a clip that belongs to no pack in the audio cache.
   */
  onPlayed?: (url: string) => void
}

/**
 * A `PlayAudio` that plays the word's clip from the content folder (served from the
 * downloaded audio pack when offline), and falls back to speech synthesis when the word
 * has no clip or the clip can't be played (e.g. its pack isn't downloaded and the app is
 * offline). It returns a promise that resolves when the word has finished playing, or
 * as soon as a newer word (or `stop()`) stops it; it never rejects.
 */
export function createAudioPlayer(opts: AudioPlayerOptions): AudioPlayer {
  const clips = new Map(opts.clips.map((c) => [c.id, c]))
  let audio: HTMLAudioElement | undefined
  const playUrl =
    opts.playUrl ??
    ((url: string) => {
      const element = new Audio(url)
      audio = element
      const finished = new Promise<void>((resolve, reject) => {
        element.addEventListener('ended', () => resolve())
        element.addEventListener('pause', () => resolve())
        element.addEventListener('error', () => reject(new Error('audio error')))
      })
      // If play() rejects, nothing awaits `finished`; keep its rejection handled.
      finished.catch(() => undefined)
      return element.play().then(() => finished)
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
  // Settles the previous word's promise when a newer word stops it.
  let supersede: () => void = () => {}
  const play = ({ audioId, text }: { audioId?: string; text: string }) => {
    const request = ++latest
    supersede()
    stop()
    const superseded = new Promise<void>((resolve) => (supersede = resolve))
    const clip = audioId ? clips.get(audioId) : undefined
    const url = clip ? `${opts.base.replace(/\/?$/, '/')}${contentUrl(clip.file)}` : undefined
    const playing = url
      ? playUrl(url).then(
          () => opts.onPlayed?.(url),
          () => {
            if (request === latest) return speak(text)
          },
        )
      : Promise.resolve(speak(text))
    return Promise.race([playing.then(() => undefined), superseded]).catch(() => undefined)
  }
  return Object.assign(play, {
    stop() {
      latest++
      supersede()
      stop()
    },
  })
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
