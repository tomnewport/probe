/**
 * Typed-answer input for Learn mode: the learner types the whole answer with no
 * suggestions, and it is accepted on the keystroke that makes it correct.
 */
import { playCue } from '../feedback/cues'
import { gradeTypedAnswer } from './grading'
import { createOnScreenKeyboard, GERMAN_LETTERS, type OnScreenKeyboard } from './onscreen-keyboard'

/** How an input compares with the accepted answers. */
export type Verdict = 'correct' | 'almost' | 'wrong'

/**
 * Tolerance rules. Vocab, grammar and story short answers share one set, `gradeTypedAnswer`
 * in `./grading` (decided in #2), which is the default; tests can plug in others. The input
 * is accepted as soon as this returns `'correct'`. `'almost'` and `'wrong'` never accept while typing; they are only
 * reported when the learner commits with Enter.
 */
export type Matcher = (input: string, accepted: readonly string[]) => Verdict

/** Strict rule: exact match, ignoring surrounding whitespace. */
export const exactMatch: Matcher = (input, accepted) =>
  accepted.includes(input.trim()) ? 'correct' : 'wrong'

/**
 * Sent (bubbling) when the learner taps "My answer should be accepted" after an answer that
 * wasn't accepted (#269). The feedback flow (`src/report/report-ui.ts`) opens its preview with it.
 */
export const ANSWER_DISPUTE_EVENT = 'probe:answer-dispute'
export interface AnswerDispute {
  /** What the learner typed. */
  input: string
  /** The answer the app showed. */
  answer: string
}

export interface TypedAnswerResult {
  /**
   * `correct`: the learner typed an accepted answer. `almost` or `wrong`: they pressed Enter
   * and the matcher returned that verdict. `revealed`: they chose "I don't know".
   */
  outcome: Verdict | 'revealed'
  /** What was in the field at that moment. */
  input: string
  /**
   * The accepted answer to show: the one matched (for `correct` and `almost`), otherwise
   * the first.
   */
  answer: string
  /** Milliseconds from render to the result. */
  responseMs: number
}

export interface TypedAnswerOptions {
  /** Accepted answers; the first is the one revealed by "I don't know". */
  accepted: readonly string[]
  /** Visible label for the field, e.g. the prompt being answered. */
  label: string
  /** Language of the expected answer (`de` or `en`), so keyboards and screen readers use it. */
  lang?: string
  /** Grading rules; defaults to the shared `gradeTypedAnswer`. */
  matcher?: Matcher
  /** Show the model spelling when it differs and make room for Continue on touch screens. */
  reviewCorrect?: boolean
  onResult: (result: TypedAnswerResult) => void
  /** Clock, injectable for tests. */
  now?: () => number
}

export interface TypedAnswer {
  root: HTMLElement
  input: HTMLInputElement
  dontKnow: HTMLButtonElement
  feedback: HTMLElement
  /** Probe's on-screen keyboard; shown only on touch devices while the field has focus. */
  keyboard: OnScreenKeyboard
}

/**
 * How long a correct answer stays on screen, with its tick, before the next card. Tests set it
 * to 0 (src/test-setup.ts) so cards advance at once.
 */
export const answerTiming = { correctPauseMs: 450 }

/**
 * Runs `next` once a correct answer has had its moment: after `answerTiming.correctPauseMs`,
 * and only if `card` is still on screen (the learner may have left).
 */
export function afterCorrect(card: Element, next: () => void): void {
  if (answerTiming.correctPauseMs <= 0) {
    next()
    return
  }
  setTimeout(() => {
    if (card.isConnected) next()
  }, answerTiming.correctPauseMs)
}

let nextId = 0

/**
 * Renders the typed-answer field and its "I don't know" button into `container`.
 *
 * Suggestions are switched off with `autocomplete`, `autocorrect`, `autocapitalize` and
 * `spellcheck`. There is no Submit button: every `input` event (keystrokes, paste and IME
 * composition updates) is checked with the matcher, and the first `'correct'` ends the
 * question; the field then becomes read-only so the learner can read their answer. Enter
 * commits whatever is typed and reports the matcher's
 * verdict (`almost` or `wrong`); Enter on an empty field or mid-composition does nothing. A field
 * holding only `.`, `!`, `?` or spaces is cleared (never mid-composition), so punctuation typed
 * after an answer that was already accepted doesn't spill into the next card. Text being edited
 * is left alone.
 */
export function renderTypedAnswer(container: HTMLElement, opts: TypedAnswerOptions): TypedAnswer {
  if (opts.accepted.length === 0) throw new Error('renderTypedAnswer needs at least one accepted answer')
  const matcher = opts.matcher ?? gradeTypedAnswer
  const now = opts.now ?? (() => performance.now())
  const started = now()
  const id = `typed-answer-${++nextId}`

  const root = document.createElement('div')
  root.className = 'typed-answer'
  root.toggleAttribute('data-review-correct', opts.reviewCorrect ?? false)

  const label = document.createElement('label')
  label.htmlFor = id
  label.textContent = opts.label

  const input = document.createElement('input')
  input.id = id
  input.type = 'text'
  input.autocomplete = 'off'
  input.setAttribute('autocorrect', 'off')
  input.setAttribute('autocapitalize', 'none')
  input.setAttribute('spellcheck', 'false')
  input.enterKeyHint = 'done'
  if (opts.lang) input.lang = opts.lang

  // On phones Probe's own keyboard replaces the phone's, opening in the answer's language.
  const keyboard = createOnScreenKeyboard(input, opts.lang === 'de' ? 'de' : 'en')
  const model = opts.accepted[0].normalize('NFC').toLowerCase()
  const count = (text: string, character: string) => text.split(character).length - 1
  const updateHints = () => {
    if (opts.lang !== 'de') return
    const typed = input.value.normalize('NFC').toLowerCase()
    keyboard.markNeeded(new Set(GERMAN_LETTERS.filter((c) => count(typed, c) < count(model, c))))
  }
  updateHints()

  const dontKnow = document.createElement('button')
  dontKnow.type = 'button'
  dontKnow.textContent = "I don't know"
  dontKnow.className = 'typed-answer-dont-know'

  // Announces the outcome; the revealed answer is also shown here.
  const feedback = document.createElement('p')
  feedback.className = 'typed-answer-feedback'
  feedback.setAttribute('role', 'status')

  // The field and its tick, which pops in on a correct answer.
  const field = document.createElement('div')
  field.className = 'typed-answer-field'
  const tick = document.createElement('span')
  tick.className = 'typed-answer-tick'
  tick.setAttribute('aria-hidden', 'true')
  tick.textContent = '✓'
  field.append(input, tick)

  root.append(label, field, dontKnow, feedback, keyboard.root)
  container.append(root)

  let done = false
  const finish = (outcome: TypedAnswerResult['outcome'], answer: string) => {
    done = true
    input.readOnly = true
    const active = document.activeElement
    // Dismiss the device keyboard so it does not cover the feedback or Continue.
    const reviewingOnTouch = outcome === 'correct' && opts.reviewCorrect && active === input
      && document.defaultView?.matchMedia?.('(pointer: coarse)').matches
    if (active === dontKnow || reviewingOnTouch) {
      feedback.tabIndex = -1
      feedback.focus({ preventScroll: reviewingOnTouch })
    }
    dontKnow.hidden = true
    label.textContent = 'Your answer'
    if (!input.value.trim()) input.hidden = label.hidden = true
    root.dataset.outcome = outcome
    if (outcome !== 'revealed') playCue(outcome === 'correct' ? 'correct' : 'wrong')
    opts.onResult({ outcome, input: input.value, answer, responseMs: now() - started })
  }

  /** Shows `prefix` followed by the answer, marked up in the answer's language. */
  const showAnswer = (prefix: string, answer: string) => {
    feedback.replaceChildren(prefix)
    const shown = document.createElement('strong')
    if (opts.lang) shown.lang = opts.lang
    shown.textContent = answer
    feedback.append(shown)
  }

  /** The accepted answer the matcher gave `verdict` for on its own, or the first. */
  const answerFor = (verdict: Verdict) =>
    opts.accepted.find((a) => matcher(input.value, [a]) === verdict) ?? opts.accepted[0]

  /** After an answer that wasn't accepted, lets the learner report that it should be. */
  const offerDispute = (answer: string) => {
    const dispute = document.createElement('button')
    dispute.type = 'button'
    dispute.className = 'typed-answer-dispute'
    dispute.textContent = 'My answer should be accepted'
    dispute.addEventListener('click', () => {
      const detail: AnswerDispute = { input: input.value.trim(), answer }
      dispute.dispatchEvent(new CustomEvent(ANSWER_DISPUTE_EVENT, { bubbles: true, detail }))
    })
    feedback.after(dispute)
  }

  const finishCorrect = () => {
    const answer = answerFor('correct')
    if (opts.reviewCorrect && input.value.trim() !== answer) showAnswer('Correct: ', answer)
    else feedback.textContent = 'Correct'
    finish('correct', answer)
  }

  input.addEventListener('input', (e) => {
    if (done) return
    // An answer is accepted on the keystroke that completes it, so final punctuation typed
    // after it (`…Moment!`) lands in the next card's field. No answer starts with `.`, `!`
    // or `?`, so clear a field that holds nothing else. Text being edited is never rewritten,
    // so the caret and any IME composition are left alone.
    if (!(e as InputEvent).isComposing && /^[\s.!?]+$/.test(input.value)) input.value = ''
    updateHints()
    if (matcher(input.value, opts.accepted) !== 'correct') return
    finishCorrect()
  })

  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return
    e.preventDefault()
    if (done || input.value.trim() === '') return
    const verdict = matcher(input.value, opts.accepted)
    if (verdict === 'correct') {
      finishCorrect()
      return
    }
    const answer = verdict === 'almost' ? answerFor('almost') : opts.accepted[0]
    showAnswer(verdict === 'almost' ? 'Almost. Answer: ' : 'Not quite. Answer: ', answer)
    offerDispute(answer)
    finish(verdict, answer)
  })

  dontKnow.addEventListener('click', () => {
    if (done) return
    const answer = opts.accepted[0]
    showAnswer('Answer: ', answer)
    // Probe's keyboard has no Enter, so this is also how a full answer that isn't accepted ends.
    if (input.value.trim()) offerDispute(answer)
    finish('revealed', answer)
  })

  return { root, input, dontKnow, feedback, keyboard }
}
