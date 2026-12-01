/**
 * Typed flashcards for vocab lessons: every item is asked in both directions (DE→EN and
 * EN→DE), missed cards come back later in the same lesson, and the lesson ends only when
 * every card has been answered correctly. Items the learner hasn't seen before are first
 * introduced once as multiple choice with audio.
 */
import type { VocabItem } from '../content/schema'
import type { Attempt } from '../learner/repository'
import { renderMultipleChoice, speakGerman, type PlayAudio } from './first-exposure'
import { renderTypedAnswer, type Matcher, type TypedAnswerResult } from './typed-answer'

export type Direction = 'de-en' | 'en-de'

export interface Flashcard {
  kind: 'typed'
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

/** The review card id for an item asked in one direction, e.g. `vocab.pfoertner:de-en`. */
export const cardId = (itemId: string, direction: Direction): string => `${itemId}:${direction}`

/** Every review card for a vocab item: one per direction. */
export const DIRECTIONS: readonly Direction[] = ['de-en', 'en-de']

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
      kind: 'typed',
      id: cardId(item.id, 'de-en'),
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
      kind: 'typed',
      id: cardId(item.id, 'en-de'),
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

/**
 * First exposure to an unseen item: the German (with audio) and a choice of English
 * meanings. Asked once, whatever the answer; the item's typed cards follow.
 */
export interface IntroCard {
  kind: 'intro'
  /** `<item id>:intro`, unique within a lesson. */
  id: string
  itemId: string
  /** The German form, with the article for nouns. */
  prompt: string
  /** The item's audio clip, if it has one. */
  audioId?: string
  /** English options in the order shown, including `answer`. */
  options: readonly string[]
  /** The item's first English meaning. */
  answer: string
}

/** Any card in a lesson. */
export type LessonCard = IntroCard | Flashcard

/** Most options shown on a first-exposure card, including the answer. */
export const INTRO_OPTIONS = 4

/** Fisher–Yates shuffle with an injectable random source. */
function shuffle<T>(values: readonly T[], random: () => number): T[] {
  const out = [...values]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export interface IntroOptions {
  /** Every item in the lesson, seen or not; the first source of wrong options. Defaults to `items`. */
  lessonItems?: readonly VocabItem[]
  /**
   * Extra items whose meanings can be used as wrong options (e.g. all vocab in the
   * bundle), after the other items in the lesson.
   */
  distractors?: readonly VocabItem[]
  /** Random source for picking and ordering options, injectable for tests. */
  random?: () => number
}

/**
 * One first-exposure card per item. Wrong options are other items' first English meanings,
 * taken from the lesson first and then from `distractors`, never one of the item's own
 * meanings; up to `INTRO_OPTIONS` options in all, in random order.
 */
export function buildIntroCards(items: readonly VocabItem[], opts: IntroOptions = {}): IntroCard[] {
  const random = opts.random ?? Math.random
  const lesson = [...new Set((opts.lessonItems ?? items).map((i) => i.en[0]))]
  const pool = [...new Set((opts.distractors ?? []).map((i) => i.en[0]))]
  return items.map((item) => {
    const own = new Set(item.en)
    const lessonWrong = shuffle(lesson.filter((m) => !own.has(m)), random)
    const poolWrong = shuffle(pool.filter((m) => !own.has(m) && !lessonWrong.includes(m)), random)
    const wrong = [...lessonWrong, ...poolWrong].slice(0, INTRO_OPTIONS - 1)
    return {
      kind: 'intro',
      id: `${item.id}:intro`,
      itemId: item.id,
      prompt: germanForm(item),
      audioId: item.audioId,
      options: shuffle([item.en[0], ...wrong], random),
      answer: item.en[0],
    }
  })
}

/**
 * The lesson's cards: a first-exposure card for each item `isSeen` says is new (in lesson
 * order), then the typed cards for every item (`buildCards`).
 */
export function buildLessonCards(
  items: readonly VocabItem[],
  isSeen: (itemId: string) => boolean,
  opts: IntroOptions = {},
): LessonCard[] {
  const unseen = items.filter((item) => !isSeen(item.id))
  return [...buildIntroCards(unseen, { ...opts, lessonItems: items }), ...buildCards(items)]
}

/**
 * Item ids the learner has already seen: any item with a recorded attempt (a lesson
 * records its first-exposure answer as an attempt, so that item is seen from then on).
 */
export function seenItemIds(attempts: readonly Pick<Attempt, 'itemId'>[]): Set<string> {
  return new Set(attempts.map((a) => a.itemId))
}

/** How many other cards come before a missed card is asked again (fewer if fewer remain). */
export const REQUEUE_GAP = 3

/**
 * The lesson's queue of cards. A correct answer removes the current card; anything else
 * (wrong, almost or "I don't know") puts it back `REQUEUE_GAP` places later, or at the end
 * if fewer cards remain. First-exposure cards are asked once: they are removed whatever
 * the answer. The lesson is complete when the queue is empty, which only happens once every
 * typed card has been answered correctly. Other lesson types (e.g. pattern variations) use
 * it with their own card type.
 */
export class FlashcardQueue<C extends { kind: string } = LessonCard> {
  private queue: C[]
  readonly total: number

  constructor(cards: readonly C[], private readonly gap = REQUEUE_GAP) {
    if (cards.length === 0) throw new Error('A flashcard lesson needs at least one card')
    this.queue = [...cards]
    this.total = cards.length
  }

  /** The card to ask now, or `undefined` when the lesson is complete. */
  get current(): C | undefined {
    return this.queue[0]
  }

  /** Cards finished so far (typed cards answered correctly, first-exposure cards answered). */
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
    if (correct || card.kind === 'intro') return
    this.queue.splice(Math.min(this.gap, this.queue.length), 0, card)
  }
}

export interface FlashcardAnswer {
  card: LessonCard
  /** For a first-exposure card: `correct` or `wrong`, with the chosen option as `input`. */
  result: TypedAnswerResult
}

export interface FlashcardLessonOptions {
  items: readonly VocabItem[]
  /**
   * Whether the learner has seen an item before (e.g. `seenItemIds(attempts).has`). Unseen
   * items get a first-exposure card. Defaults to every item being unseen.
   */
  isSeen?: (itemId: string) => boolean
  /** Extra items for wrong options on first-exposure cards (e.g. all vocab in the bundle). */
  distractors?: readonly VocabItem[]
  /**
   * Plays a word on a first-exposure card (e.g. `createAudioPlayer(...)`). Defaults to the
   * browser's speech synthesis.
   */
  playAudio?: PlayAudio
  /** Random source for first-exposure options, injectable for tests. */
  random?: () => number
  /** Grading rules for the typed answer; defaults to the shared `gradeTypedAnswer`. */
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
  const queue = new FlashcardQueue(
    buildLessonCards(opts.items, opts.isSeen ?? (() => false), {
      distractors: opts.distractors,
      random: opts.random,
    }),
  )
  const playAudio: PlayAudio = opts.playAudio ?? (({ text }) => speakGerman(text))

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

  // Enter in the read-only field or on Continue continues after a miss. Capture phase, so
  // this sees the keydown before the field does, and the Enter that commits a wrong answer
  // doesn't also skip past it.
  card.addEventListener(
    'keydown',
    (e) => {
      if (!awaitingContinue || e.key !== 'Enter' || e.isComposing) return
      // Enter on another button on the card (Listen again, an answered option) does that
      // button's own thing rather than moving on.
      if (e.target instanceof HTMLButtonElement && !e.target.classList.contains('flashcards-continue')) return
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
    card.dataset.kind = current.kind
    if (current.kind === 'intro') {
      showIntro(current)
      return
    }
    card.dataset.direction = current.direction
    const heading = document.createElement('p')
    heading.className = 'flashcards-direction'
    heading.textContent = current.direction === 'de-en' ? 'German → English' : 'English → German'
    const prompt = promptElement(current.prompt, current.promptLang)
    card.append(heading, prompt)

    const field = renderTypedAnswer(card, {
      accepted: current.accepted,
      label: current.direction === 'de-en' ? 'Type the English' : 'Type the German (nouns with der, die or das)',
      lang: current.answerLang,
      matcher: opts.matcher,
      now: opts.now,
      onResult: (result) => onResult(current, result, current.answerLang),
    })
    // So a screen reader announces the word being asked when focus lands on the field.
    field.input.setAttribute('aria-describedby', prompt.id)
    field.input.focus()
  }

  function promptElement(text: string, lang: string): HTMLElement {
    const prompt = document.createElement('p')
    prompt.className = 'flashcards-prompt'
    prompt.id = `flashcards-prompt-${++nextPromptId}`
    prompt.lang = lang
    prompt.textContent = text
    return prompt
  }

  /** A correct answer moves straight on; anything else shows Continue until the learner moves on. */
  function onResult(current: LessonCard, result: TypedAnswerResult, answerLang: string) {
    opts.onAnswer?.({ card: current, result })
    if (result.outcome === 'correct') {
      // Includes the answer so consecutive correct cards don't repeat identical text,
      // which some screen readers would not announce again.
      const answer = document.createElement('span')
      answer.lang = answerLang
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
    return cont
  }

  /** First exposure: the German with audio, and a choice of English meanings. */
  function showIntro(current: IntroCard) {
    delete card.dataset.direction
    const heading = document.createElement('p')
    heading.className = 'flashcards-direction'
    heading.textContent = 'New word'
    const prompt = promptElement(current.prompt, 'de')
    const word = { audioId: current.audioId, text: current.prompt }
    const listen = document.createElement('button')
    listen.type = 'button'
    listen.className = 'flashcards-listen'
    listen.textContent = 'Listen again'
    listen.addEventListener('click', () => playAudio(word))
    card.append(heading, prompt, listen)

    const choice = renderMultipleChoice(card, {
      options: current.options,
      answer: current.answer,
      label: 'Choose the English',
      lang: 'en',
      now: opts.now,
      onResult: (result) => {
        const cont = onResult(current, result, 'en')
        // The chosen option no longer does anything; move focus to Continue.
        cont?.focus()
      },
    })
    choice.root.setAttribute('aria-describedby', prompt.id)
    choice.buttons[0]?.focus()
    playAudio(word)
  }

  show()
  return { root, queue }
}
