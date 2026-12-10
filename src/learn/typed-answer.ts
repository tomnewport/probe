/**
 * Typed-answer input for Learn mode: the learner types the whole answer with no
 * suggestions, and it is accepted on the keystroke that makes it correct.
 */
import { gradeTypedAnswer } from './grading'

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
  onResult: (result: TypedAnswerResult) => void
  /** Clock, injectable for tests. */
  now?: () => number
}

export interface TypedAnswer {
  root: HTMLElement
  input: HTMLInputElement
  dontKnow: HTMLButtonElement
}

const PUNCTUATION_KEYS = [
  [',', 'comma'],
  ['.', 'period'],
  ['?', 'question mark'],
  ['!', 'exclamation mark'],
  ["'", 'apostrophe'],
  ['-', 'hyphen'],
] as const

let nextId = 0

/**
 * Renders the typed-answer field and its "I don't know" button into `container`.
 *
 * Suggestions are switched off with `autocomplete`, `autocorrect`, `autocapitalize` and
 * `spellcheck`. There is no Submit button: every `input` event (keystrokes, paste and IME
 * composition updates) is checked with the matcher, and the first `'correct'` ends the
 * question; the field then becomes read-only rather than disabled, so focus and the on-screen
 * keyboard stay put for the next card. Enter commits whatever is typed and reports the matcher's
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

  const punctuation = document.createElement('div')
  punctuation.className = 'typed-answer-punctuation'
  punctuation.setAttribute('role', 'group')
  punctuation.setAttribute('aria-label', 'Punctuation')
  const keys = PUNCTUATION_KEYS.map(([character, name]) => {
    const key = document.createElement('button')
    key.type = 'button'
    key.textContent = character
    key.setAttribute('aria-label', `Insert ${name}`)
    // Keep the keyboard open and retain the selection when a key is tapped.
    key.addEventListener('pointerdown', (e) => {
      if (document.activeElement === input) e.preventDefault()
    })
    key.addEventListener('click', () => {
      if (input.readOnly) return
      input.focus()
      input.setRangeText(character, input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length, 'end')
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: character }))
    })
    return key
  })
  punctuation.append(...keys)

  const dontKnow = document.createElement('button')
  dontKnow.type = 'button'
  dontKnow.textContent = "I don't know"

  // Announces the outcome; the revealed answer is also shown here.
  const feedback = document.createElement('p')
  feedback.className = 'typed-answer-feedback'
  feedback.setAttribute('role', 'status')

  root.append(label, punctuation, input, dontKnow, feedback)
  container.append(root)

  let done = false
  const finish = (outcome: TypedAnswerResult['outcome'], answer: string) => {
    done = true
    input.readOnly = true
    dontKnow.setAttribute('aria-disabled', 'true')
    keys.forEach((key) => (key.disabled = true))
    root.dataset.outcome = outcome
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

  input.addEventListener('input', (e) => {
    if (done) return
    // An answer is accepted on the keystroke that completes it, so final punctuation typed
    // after it (`…Moment!`) lands in the next card's field. No answer starts with `.`, `!`
    // or `?`, so clear a field that holds nothing else. Text being edited is never rewritten,
    // so the caret and any IME composition are left alone.
    if (!(e as InputEvent).isComposing && /^[\s.!?]+$/.test(input.value)) input.value = ''
    if (matcher(input.value, opts.accepted) !== 'correct') return
    feedback.textContent = 'Correct'
    finish('correct', answerFor('correct'))
  })

  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return
    e.preventDefault()
    if (done || input.value.trim() === '') return
    const verdict = matcher(input.value, opts.accepted)
    if (verdict === 'correct') {
      feedback.textContent = 'Correct'
      finish('correct', answerFor('correct'))
      return
    }
    const answer = verdict === 'almost' ? answerFor('almost') : opts.accepted[0]
    showAnswer(verdict === 'almost' ? 'Almost. Answer: ' : 'Not quite. Answer: ', answer)
    finish(verdict, answer)
  })

  dontKnow.addEventListener('click', () => {
    if (done) return
    const answer = opts.accepted[0]
    showAnswer('Answer: ', answer)
    finish('revealed', answer)
  })

  return { root, input, dontKnow }
}
