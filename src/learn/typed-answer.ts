/**
 * Typed-answer input for Learn mode: the learner types the whole answer with no
 * suggestions, and it is accepted on the keystroke that makes it correct.
 */

/** How an input compares with the accepted answers. */
export type Verdict = 'correct' | 'almost' | 'wrong'

/**
 * Tolerance rules, pluggable so vocab, grammar and stories can share one set of grading
 * rules (decided in #2, implemented in #26). The input is accepted as soon as this
 * returns `'correct'`. `'almost'` and `'wrong'` never accept while typing.
 */
export type Matcher = (input: string, accepted: readonly string[]) => Verdict

/** Default rule until the shared grading rules land: exact match, ignoring surrounding whitespace. */
export const exactMatch: Matcher = (input, accepted) =>
  accepted.includes(input.trim()) ? 'correct' : 'wrong'

export interface TypedAnswerResult {
  /** `correct`: the learner typed an accepted answer. `revealed`: they chose "I don't know". */
  outcome: 'correct' | 'revealed'
  /** What was in the field at that moment. */
  input: string
  /** The accepted answer to show: the one matched, or the first if revealed. */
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

let nextId = 0

/**
 * Renders the typed-answer field and its "I don't know" button into `container`.
 *
 * Suggestions are switched off with `autocomplete`, `autocorrect`, `autocapitalize` and
 * `spellcheck`. There is no Submit button: every `input` event (keystrokes, paste and IME
 * composition updates) is checked with the matcher, and the first `'correct'` ends the
 * question. The field then becomes read-only rather than disabled, so focus and the
 * on-screen keyboard stay put for the next card.
 */
export function renderTypedAnswer(container: HTMLElement, opts: TypedAnswerOptions): TypedAnswer {
  if (opts.accepted.length === 0) throw new Error('renderTypedAnswer needs at least one accepted answer')
  const matcher = opts.matcher ?? exactMatch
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

  const dontKnow = document.createElement('button')
  dontKnow.type = 'button'
  dontKnow.textContent = "I don't know"

  // Announces the outcome; the revealed answer is also shown here.
  const feedback = document.createElement('p')
  feedback.className = 'typed-answer-feedback'
  feedback.setAttribute('role', 'status')

  root.append(label, input, dontKnow, feedback)
  container.append(root)

  let done = false
  const finish = (outcome: TypedAnswerResult['outcome'], answer: string) => {
    done = true
    input.readOnly = true
    dontKnow.setAttribute('aria-disabled', 'true')
    root.dataset.outcome = outcome
    opts.onResult({ outcome, input: input.value, answer, responseMs: now() - started })
  }

  input.addEventListener('input', () => {
    if (done) return
    if (matcher(input.value, opts.accepted) !== 'correct') return
    const answer = opts.accepted.find((a) => matcher(input.value, [a]) === 'correct') ?? opts.accepted[0]
    feedback.textContent = 'Correct'
    finish('correct', answer)
  })

  dontKnow.addEventListener('click', () => {
    if (done) return
    const answer = opts.accepted[0]
    feedback.replaceChildren('Answer: ')
    const shown = document.createElement('strong')
    if (opts.lang) shown.lang = opts.lang
    shown.textContent = answer
    feedback.append(shown)
    finish('revealed', answer)
  })

  return { root, input, dontKnow }
}
