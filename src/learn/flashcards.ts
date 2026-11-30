/**
 * Typed flashcards for vocab lessons: every item is asked in both directions (DE→EN and
 * EN→DE), missed cards come back later in the same lesson, and the lesson ends only when
 * every card has been answered correctly.
 */
import type { VocabItem } from '../content/schema'
import { renderTypedAnswer, type Matcher, type TypedAnswerResult } from './typed-answer'

export type Direction = 'de-en' | 'en-de'

export interface Flashcard {
  /** `<item id>:<direction>`, unique within a lesson. */
  id: string
  itemId: string
  direction: Direction
  /** What the learner sees. */
  prompt: string
  /** Accepted answers; the first is the one shown after a miss. */
  accepted: readonly string[]
  /** Language of the prompt and of the expected answer. */
  promptLang: 'de' | 'en'
  answerLang: 'de' | 'en'
}

/** The German form with its article for nouns (`der Pförtner`), otherwise as written. */
export function germanForm(item: VocabItem): string {
  return item.partOfSpeech === 'noun' && item.article ? `${item.article} ${item.de}` : item.de
}

/**
 * Two cards per item. All DE→EN cards come first (recognition), then all EN→DE cards
 * (production), each in the lesson's item order. EN→DE answers for nouns must include the
 * article.
 */
export function buildCards(items: readonly VocabItem[]): Flashcard[] {
  const deEn = items.map(
    (item): Flashcard => ({
      id: `${item.id}:de-en`,
      itemId: item.id,
      direction: 'de-en',
      prompt: germanForm(item),
      accepted: item.en,
      promptLang: 'de',
      answerLang: 'en',
    }),
  )
  const enDe = items.map(
    (item): Flashcard => ({
      id: `${item.id}:en-de`,
      itemId: item.id,
      direction: 'en-de',
      prompt: item.en[0],
      accepted: [germanForm(item)],
      promptLang: 'en',
      answerLang: 'de',
    }),
  )
  return [...deEn, ...enDe]
}

/** How many other cards come before a missed card is asked again (fewer if fewer remain). */
export const REQUEUE_GAP = 3

/**
 * The lesson's queue of cards. A correct answer removes the current card; anything else
 * (wrong, almost or "I don't know") puts it back `REQUEUE_GAP` places later, or at the end
 * if fewer cards remain. The lesson is complete when the queue is empty, which only happens
 * once every card has been answered correctly.
 */
export class FlashcardQueue {
  private queue: Flashcard[]
  readonly total: number

  constructor(cards: readonly Flashcard[], private readonly gap = REQUEUE_GAP) {
    if (cards.length === 0) throw new Error('A flashcard lesson needs at least one card')
    this.queue = [...cards]
    this.total = cards.length
  }

  /** The card to ask now, or `undefined` when the lesson is complete. */
  get current(): Flashcard | undefined {
    return this.queue[0]
  }

  /** Cards answered correctly so far. */
  get done(): number {
    return this.total - this.queue.length
  }

  get complete(): boolean {
    return this.queue.length === 0
  }

  /** Records the outcome for the current card and moves on. */
  answer(correct: boolean): void {
    const card = this.queue.shift()
    if (!card) throw new Error('The lesson is already complete')
    if (correct) return
    this.queue.splice(Math.min(this.gap, this.queue.length), 0, card)
  }
}

export interface FlashcardAnswer {
  card: Flashcard
  result: TypedAnswerResult
}

export interface FlashcardLessonOptions {
  items: readonly VocabItem[]
  /** Grading rules for the typed answer; defaults to the component's `exactMatch`. */
  matcher?: Matcher
  /** Called after every answer, e.g. to record the attempt and its response time. */
  onAnswer?: (answer: FlashcardAnswer) => void
  /** Called once, when every card has been answered correctly. */
  onComplete?: () => void
  /** Clock, injectable for tests. */
  now?: () => number
}

let nextPromptId = 0

export interface FlashcardLesson {
  root: HTMLElement
  queue: FlashcardQueue
}

/**
 * Renders a typed-flashcard lesson into `container`. A correct answer moves straight to the
 * next card. After a miss, the correct answer stays on screen (shown by the typed-answer
 * field) until the learner presses Continue or Enter; the card is then requeued.
 */
export function renderFlashcardLesson(container: HTMLElement, opts: FlashcardLessonOptions): FlashcardLesson {
  const queue = new FlashcardQueue(buildCards(opts.items))

  const root = document.createElement('div')
  root.className = 'flashcards'

  const progress = document.createElement('p')
  progress.className = 'flashcards-progress'

  const card = document.createElement('div')
  card.className = 'flashcards-card'

  // Announces the previous card's outcome once the field that showed it is replaced.
  const status = document.createElement('p')
  status.className = 'visually-hidden'
  status.setAttribute('role', 'status')

  root.append(progress, card, status)
  container.append(root)

  let awaitingContinue = false

  const next = (correct: boolean) => {
    awaitingContinue = false
    queue.answer(correct)
    show()
  }

  // Enter in the read-only field continues after a miss. Capture phase, so this sees the
  // keydown before the field does, and the Enter that commits a wrong answer doesn't also
  // skip past it.
  card.addEventListener(
    'keydown',
    (e) => {
      if (!awaitingContinue || e.key !== 'Enter' || e.isComposing) return
      e.preventDefault()
      // A held Enter (auto-repeat) must not skip past the answer shown after a miss.
      if (e.repeat) {
        e.stopPropagation()
        return
      }
      e.stopPropagation()
      next(false)
    },
    true,
  )

  function show() {
    const current = queue.current
    progress.textContent = `${queue.done} of ${queue.total} cards`
    if (!current) {
      root.dataset.complete = 'true'
      const done = document.createElement('p')
      done.className = 'flashcards-done'
      done.tabIndex = -1
      done.textContent = 'Lesson complete: every card answered correctly.'
      card.replaceChildren(done)
      // The focused input has just been removed; move focus to the message so it is read out
      // instead of focus falling back to the page. The last "Correct" stays in `status`.
      done.focus()
      opts.onComplete?.()
      return
    }

    card.replaceChildren()
    card.dataset.direction = current.direction
    const heading = document.createElement('p')
    heading.className = 'flashcards-direction'
    heading.textContent = current.direction === 'de-en' ? 'German → English' : 'English → German'
    const prompt = document.createElement('p')
    prompt.className = 'flashcards-prompt'
    prompt.id = `flashcards-prompt-${++nextPromptId}`
    prompt.lang = current.promptLang
    prompt.textContent = current.prompt
    card.append(heading, prompt)

    const field = renderTypedAnswer(card, {
      accepted: current.accepted,
      label: current.direction === 'de-en' ? 'Type the English' : 'Type the German (nouns with der, die or das)',
      lang: current.answerLang,
      matcher: opts.matcher,
      now: opts.now,
      onResult: (result) => {
        opts.onAnswer?.({ card: current, result })
        if (result.outcome === 'correct') {
          // Includes the answer so consecutive correct cards don't repeat identical text,
          // which some screen readers would not announce again.
          const answer = document.createElement('span')
          answer.lang = current.answerLang
          answer.textContent = result.answer
          status.replaceChildren('Correct: ', answer)
          next(true)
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
      },
    })
    // So a screen reader announces the word being asked when focus lands on the field.
    field.input.setAttribute('aria-describedby', prompt.id)
    field.input.focus()
  }

  show()
  return { root, queue }
}
