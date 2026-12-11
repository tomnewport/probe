/**
 * Pattern-variation grammar lessons: the learner reads a few worked examples of one
 * pattern, then types their own variations of it. Any listed model answer is accepted, and
 * missed variations come back later in the lesson until they are answered correctly.
 */
import { PATTERN_EXAMPLES, PATTERN_VARIATIONS, type GrammarPattern } from '../content/schema'
import { FlashcardQueue, REQUEUE_GAP } from './flashcards'
import { afterCorrect, renderTypedAnswer, type Matcher, type TypedAnswerResult } from './typed-answer'
import { setLessonProgress } from '../shell/lesson'

/** One typed variation prompt. */
export interface VariationCard {
  kind: 'variation'
  /**
   * `<pattern id>:<variation id>`: stable across content edits that add, remove or reorder
   * variations, so it can key review history.
   */
  id: string
  /** The grammar pattern's id. */
  itemId: string
  prompt: string
  /** Every listed model answer is accepted; the first is the one shown after a miss. */
  accepted: readonly string[]
}

/** One card per variation, in authored order. */
export function buildVariationCards(pattern: GrammarPattern): VariationCard[] {
  return pattern.variations.map((v) => ({
    kind: 'variation',
    id: `${pattern.id}:${v.id}`,
    itemId: pattern.id,
    prompt: v.prompt,
    accepted: v.answers,
  }))
}

/**
 * Checks the pattern has 2–4 examples and 6–10 variations with distinct ids. Content
 * validation already enforces this; checking here too keeps a hand-built pattern from
 * rendering a lesson that doesn't follow the format.
 */
function assertLessonShape(pattern: GrammarPattern): void {
  const inRange = (n: number, r: { min: number; max: number }) => n >= r.min && n <= r.max
  if (!inRange(pattern.examples.length, PATTERN_EXAMPLES)) {
    throw new Error(`A pattern lesson needs ${PATTERN_EXAMPLES.min}–${PATTERN_EXAMPLES.max} examples`)
  }
  if (!inRange(pattern.variations.length, PATTERN_VARIATIONS)) {
    throw new Error(`A pattern lesson needs ${PATTERN_VARIATIONS.min}–${PATTERN_VARIATIONS.max} variations`)
  }
  if (new Set(pattern.variations.map((v) => v.id)).size !== pattern.variations.length) {
    throw new Error('A pattern lesson needs a distinct id on every variation')
  }
}

export interface VariationAnswer {
  card: VariationCard
  result: TypedAnswerResult
}

export interface PatternLessonOptions {
  pattern: GrammarPattern
  /** Grading rules for the typed answer; defaults to the component's `exactMatch`. */
  matcher?: Matcher
  /** Called after every answer, e.g. to record the attempt and its response time. */
  onAnswer?: (answer: VariationAnswer) => void
  /** Called once, when every variation has been answered correctly. */
  onComplete?: () => void
  /** Called as each variation is shown. */
  onCard?: (card: VariationCard) => void
  /** The host character's reaction slot (#117), placed just above the answer input; it takes no space. */
  reactionSlot?: HTMLElement
  /** Clock, injectable for tests. */
  now?: () => number
}

export interface PatternLesson {
  root: HTMLElement
  queue: FlashcardQueue<VariationCard>
}

let nextPromptId = 0

/**
 * Renders a pattern-variation lesson into `container`. It opens on the pattern's title,
 * explanation and examples (German with English) with a Start button; Start replaces them
 * with the variation prompts, one at a time in a typed-answer field. A correct answer moves
 * straight on. After a miss ("almost", wrong or "I don't know") the answer stays on screen
 * until Continue or Enter, and the prompt is asked again `REQUEUE_GAP` prompts later. The
 * lesson ends when every variation has been answered correctly.
 */
export function renderPatternLesson(container: HTMLElement, opts: PatternLessonOptions): PatternLesson {
  const { pattern } = opts
  assertLessonShape(pattern)
  const queue = new FlashcardQueue(buildVariationCards(pattern), REQUEUE_GAP)

  const root = document.createElement('div')
  root.className = 'flashcards pattern-lesson'
  container.append(root)

  const title = document.createElement('h2')
  title.className = 'pattern-title'
  title.textContent = pattern.title
  root.append(title)

  showExamples()
  return { root, queue }

  function showExamples() {
    root.dataset.phase = 'examples'
    const intro = document.createElement('div')
    intro.className = 'pattern-examples'
    if (pattern.explanation) {
      const explanation = document.createElement('p')
      explanation.textContent = pattern.explanation
      intro.append(explanation)
    }
    const list = document.createElement('ul')
    for (const example of pattern.examples) {
      const li = document.createElement('li')
      const de = document.createElement('span')
      de.className = 'pattern-example-de'
      de.lang = 'de'
      de.textContent = example.de
      const en = document.createElement('span')
      en.className = 'pattern-example-en'
      en.textContent = example.en
      li.append(de, ' ', en)
      list.append(li)
    }
    const start = document.createElement('button')
    start.type = 'button'
    start.className = 'pattern-start'
    start.textContent = 'Start variations'
    start.addEventListener('click', () => {
      intro.remove()
      showVariations()
    })
    intro.append(list, start)
    root.append(intro)
    start.focus()
  }

  function showVariations() {
    root.dataset.phase = 'variations'
    const progress = document.createElement('p')
    progress.className = 'flashcards-progress activity-progress'
    const card = document.createElement('div')
    card.className = 'flashcards-card'
    // Announces the previous prompt's outcome once the field that showed it is replaced.
    const status = document.createElement('p')
    status.className = 'visually-hidden'
    status.setAttribute('role', 'status')
    root.append(progress, card, status)

    let awaitingContinue = false
    const next = (correct: boolean) => {
      awaitingContinue = false
      queue.answer(correct)
      show()
    }

    // Enter after a miss continues. Capture phase, so the Enter that commits a wrong answer
    // doesn't also skip past it, and a held Enter (auto-repeat) doesn't either.
    card.addEventListener(
      'keydown',
      (e) => {
        if (!awaitingContinue || e.key !== 'Enter' || e.isComposing) return
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) next(false)
      },
      true,
    )

    function show() {
      const current = queue.current
      progress.textContent = `${queue.done} of ${queue.total} variations`
      setLessonProgress({ done: queue.done, total: queue.total })
      if (!current) {
        root.dataset.complete = 'true'
        const done = document.createElement('p')
        done.className = 'flashcards-done'
        done.tabIndex = -1
        done.textContent = 'Lesson complete: every variation answered correctly.'
        card.replaceChildren(done)
        done.focus()
        opts.onComplete?.()
        return
      }

      const prompt = document.createElement('p')
      prompt.className = 'flashcards-prompt'
      prompt.id = `pattern-prompt-${++nextPromptId}`
      prompt.textContent = current.prompt
      card.replaceChildren(prompt, ...(opts.reactionSlot ? [opts.reactionSlot] : []))
      opts.onCard?.(current)

      const field = renderTypedAnswer(card, {
        accepted: current.accepted,
        label: 'Type it in German',
        lang: 'de',
        matcher: opts.matcher,
        now: opts.now,
        onResult: (result) => onResult(current, result),
      })
      field.input.setAttribute('aria-describedby', prompt.id)
      field.input.focus()
    }

    function onResult(current: VariationCard, result: TypedAnswerResult) {
      opts.onAnswer?.({ card: current, result })
      if (result.outcome === 'correct') {
        const answer = document.createElement('span')
        answer.lang = 'de'
        answer.textContent = result.answer
        status.replaceChildren('Correct: ', answer)
        afterCorrect(card, () => next(true))
        return
      }
      status.textContent = ''
      awaitingContinue = true
      const cont = document.createElement('button')
      cont.type = 'button'
      cont.className = 'flashcards-continue'
      cont.textContent = 'Continue'
      cont.addEventListener('click', () => {
        if (awaitingContinue) next(false)
      })
      card.append(cont)
    }

    show()
  }
}
