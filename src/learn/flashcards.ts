/**
 * Typed flashcards for vocab lessons: every item is asked in both directions (DE→EN and
 * EN→DE), missed cards come back later in the same lesson, and the lesson ends only when
 * every card has been answered correctly. Items the learner hasn't seen before are first
 * introduced once as multiple choice with audio. A review session passes the cards that are
 * due instead, which may also be grammar variations and conversation prompts.
 */
import type { ConversationNode, VocabItem } from '../content/schema'
import type { Attempt } from '../learner/repository'
import { authoredChoiceOptions, shuffle } from './choice-options'
import { renderConversation, type ConversationAnswer, type ConversationOptions } from './conversation'
import { germanForm, spokenForm } from './german-form'
import { renderGermanWord } from './word-breakdown'
import { renderWordInfo, renderWordInfoDisclosure } from './word-info'
import { renderMultipleChoice, speakGerman, type PlayAudio } from './first-exposure'
import type { VariationCard } from './pattern-variation'
import { renderTypedAnswer, type Matcher, type TypedAnswerResult } from './typed-answer'
import { normaliseAnswer } from './grading'
import { deEnAnswers, sharesVocabAnswer, uniqueAnswers, vocabAnswers } from './vocab-answers'
import { setLessonProgress, setQuestionLine } from '../shell/lesson'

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
  /** Optional word-parts or information card for the scored answer. */
  reference?: VocabItem
}

/** The review card id for an item asked in one direction, e.g. `vocab.pfoertner:de-en`. */
export const cardId = (itemId: string, direction: Direction): string => `${itemId}:${direction}`

/** Every review card for a vocab item: one per direction. */
export const DIRECTIONS: readonly Direction[] = ['de-en', 'en-de']

export { germanForm }

/**
 * Two cards per item. All DE→EN cards come first (recognition), then all EN→DE cards
 * (production), each in the lesson's item order. Noun answers must include the article in
 * both directions: the German one for EN→DE, and `the` for DE→EN (#168).
 */
export function buildCards(items: readonly VocabItem[]): Flashcard[] {
  const deEn = items.map(
    (item): Flashcard => ({
      kind: 'typed',
      id: cardId(item.id, 'de-en'),
      itemId: item.id,
      direction: 'de-en',
      prompt: germanForm(item),
      accepted: deEnAnswers(item),
      promptLang: 'de',
      answerLang: 'en',
      ...(item.parts || item.wordInfo ? { reference: item } : {}),
    }),
  )
  const enDe = items.map(
    (item): Flashcard => ({
      kind: 'typed',
      id: cardId(item.id, 'en-de'),
      itemId: item.id,
      direction: 'en-de',
      // A noun's prompt carries `the`, so it is clear the German needs its article (#273).
      prompt: deEnAnswers(item)[0],
      accepted: vocabAnswers(item, 'de'),
      promptLang: 'en',
      answerLang: 'de',
      ...(item.parts || item.wordInfo ? { reference: item } : {}),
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
  /** What speech synthesis says without a clip, when it isn't `prompt`. */
  spoken?: string
  /** English options in the order shown, including `answer`. */
  options: readonly string[]
  /** The item's first English meaning. */
  answer: string
  /** Optional word-parts or information card for the new term. */
  reference?: VocabItem
}

/** Any card in a lesson. */
export type LessonCard = IntroCard | Flashcard

/**
 * One conversation prompt asked on its own, as in a review: the reply is graded and the card
 * ends there, without following the prompt's branches.
 */
export interface ConversationCard {
  kind: 'conversation'
  /** The node's id, which is also its review card id. */
  id: string
  itemId: string
  node: ConversationNode
}

/** Any card the flashcard renderer can ask. */
export type SessionCard = LessonCard | VariationCard | ConversationCard

/** Most options shown on a first-exposure card, including the answer. */
export const INTRO_OPTIONS = 4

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
 * One first-exposure card per item. An authored decoy bank takes priority. Otherwise use
 * other items' first English meanings from the lesson, then from `distractors`, excluding
 * items that share an accepted answer in either language.
 */
export function buildIntroCards(items: readonly VocabItem[], opts: IntroOptions = {}): IntroCard[] {
  const random = opts.random ?? Math.random
  const lesson = opts.lessonItems ?? items
  const pool = opts.distractors ?? []
  const fallbackOptions = (item: VocabItem) => {
    const eligible = (other: VocabItem) => other.id !== item.id && !sharesVocabAnswer(item, other)
    const lessonWrong = shuffle(uniqueAnswers(lesson.filter(eligible).map((other) => other.en[0])), random)
    const used = new Set(lessonWrong.map(normaliseAnswer))
    const poolWrong = shuffle(
      uniqueAnswers(pool.filter(eligible).map((other) => other.en[0])).filter((meaning) => !used.has(normaliseAnswer(meaning))),
      random,
    )
    // Questions go with questions and statements with statements, so the mark isn't a clue.
    const isQuestion = (text: string) => text.endsWith('?')
    const alike = (meaning: string) => isQuestion(meaning) === isQuestion(item.en[0])
    const all = [...lessonWrong, ...poolWrong]
    const wrong = [...all.filter(alike), ...all.filter((meaning) => !alike(meaning))].slice(0, INTRO_OPTIONS - 1)
    return shuffle([item.en[0], ...wrong], random)
  }
  return items.map((item) => ({
    kind: 'intro',
    id: `${item.id}:intro`,
    itemId: item.id,
    prompt: germanForm(item),
    audioId: item.audioId,
    ...(item.spoken ? { spoken: spokenForm(item) } : {}),
    options: authoredChoiceOptions(item, INTRO_OPTIONS, random) ?? fallbackOptions(item),
    answer: item.en[0],
    ...(item.parts || item.wordInfo ? { reference: item } : {}),
  }))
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
export class FlashcardQueue<C extends { kind: string } = SessionCard> {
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

  /** The cards still to answer, the current one first. */
  get remaining(): readonly C[] {
    return this.queue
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
  card: SessionCard
  /**
   * For a first-exposure card: `correct` or `wrong`, with the chosen option as `input`. For a
   * conversation card: `wrong` if graded Missed, otherwise `correct`, with a typed reply as
   * `input`.
   */
  result: TypedAnswerResult
  /** For a conversation card: the reply and its self-grade. */
  conversation?: ConversationAnswer
}

export interface FlashcardLessonOptions {
  /** The lesson's vocab items; each is asked in both directions. Ignored when `cards` is given. */
  items?: readonly VocabItem[]
  /** Cards to ask instead of building them from `items`, in this order (e.g. the reviews due). */
  cards?: readonly SessionCard[]
  /** Queue to resume, with `cards` still supplying the original progress total. */
  queue?: FlashcardQueue<SessionCard>
  /** Shown once every card has been answered correctly. */
  doneText?: string
  /** Speaker names, prompt audio and recording for conversation cards. */
  conversation?: Pick<ConversationOptions, 'cast' | 'playPrompt' | 'recorder' | 'transcriber' | 'speechNotice' | 'checkGrammar'>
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
  /** Called as each card is shown, e.g. so the host character can react to a first-exposure card. */
  onCard?: (card: SessionCard) => void
  /**
   * The host character's reaction slot (#117). It is placed on each typed, grammar and
   * first-exposure card just above the answer input, and takes no space there.
   */
  reactionSlot?: HTMLElement
  /** Clock, injectable for tests. */
  now?: () => number
}

let nextPromptId = 0

export interface FlashcardLesson {
  root: HTMLElement
  queue: FlashcardQueue<SessionCard>
  /** Closes any open word-part tooltip when leaving the session. */
  dispose(): void
  /** Applies a grade already shown to the learner before saving the queue for resumption. */
  pause(): void
}

/**
 * Renders a flashcard session into `container`. Typed and multiple-choice vocabulary
 * answers and typed grammar reviews stay visible after scoring, until Continue or Enter.
 * A missed typed card returns later in the session.
 */
export function renderFlashcardLesson(container: HTMLElement, opts: FlashcardLessonOptions): FlashcardLesson {
  const cards = opts.cards ?? buildLessonCards(opts.items ?? [], opts.isSeen ?? (() => false), {
    distractors: opts.distractors,
    random: opts.random,
  })
  const queue = opts.queue ?? new FlashcardQueue<SessionCard>(cards)
  const playAudio: PlayAudio = opts.playAudio ?? (({ text }) => speakGerman(text))
  // Progress is counted in words (or, when the cards aren't all vocabulary, items): a word is
  // done once none of its cards are left. Counting cards (two or three a word) read as a much
  // longer lesson than it is.
  const allItems = new Set(cards.map((c) => c.itemId))
  const allVocab = cards.every((c) => c.kind === 'typed' || c.kind === 'intro')
  const progressText = () => {
    const done = allItems.size - new Set(queue.remaining.map((c) => c.itemId)).size
    const total = allItems.size
    const unit = allVocab ? (total === 1 ? 'word' : 'words') : total === 1 ? 'item' : 'items'
    return `${done} of ${total} ${unit}`
  }
  const reportProgress = () =>
    setLessonProgress({ done: allItems.size - new Set(queue.remaining.map((c) => c.itemId)).size, total: allItems.size })

  const root = document.createElement('div')
  root.className = 'flashcards'

  const progress = document.createElement('p')
  progress.className = 'flashcards-progress activity-progress'

  const card = document.createElement('div')
  card.className = 'flashcards-card'

  // Announces a conversation grade once its self-grading screen is replaced.
  const status = document.createElement('p')
  status.className = 'visually-hidden'
  status.setAttribute('role', 'status')

  root.append(progress, card, status)
  container.append(root)

  let pendingGrade: boolean | undefined
  let reveal: AbortController | undefined
  const clearReveal = () => {
    reveal?.abort()
    reveal = undefined
  }

  const next = (correct: boolean) => {
    pendingGrade = undefined
    clearReveal()
    queue.answer(correct)
    show()
  }

  // Capture Enter to advance a scored card. The key that commits a wrong answer reaches
  // the field after this check, so it cannot also skip past the answer reveal.
  card.addEventListener(
    'keydown',
    (e) => {
      if (pendingGrade === undefined || e.key !== 'Enter' || e.isComposing) return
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
      next(pendingGrade)
    },
    true,
  )

  function show() {
    const current = queue.current
    progress.textContent = progressText()
    reportProgress()
    if (!current) {
      delete card.dataset.reportCardId
      delete card.dataset.reportPrompt
      root.dataset.complete = 'true'
      const done = document.createElement('p')
      done.className = 'flashcards-done'
      done.tabIndex = -1
      done.textContent = opts.doneText ?? 'Lesson complete: every card answered correctly.'
      card.replaceChildren(done)
      // The focused input has just been removed; move focus to the message so it is read out
      // instead of focus falling back to the page.
      done.focus()
      opts.onComplete?.()
      return
    }

    card.replaceChildren()
    card.dataset.kind = current.kind
    card.dataset.reportCardId = current.id
    card.dataset.reportPrompt = current.kind === 'conversation' ? current.node.prompt : current.prompt
    opts.onCard?.(current)
    // The card's line ("New word", "German → English") also names the question in the session
    // header, once the card is built.
    queueMicrotask(() => {
      if (queue.current === current) setQuestionLine(card.querySelector('.flashcards-direction')?.textContent ?? null)
    })
    if (current.kind === 'intro') {
      showIntro(current)
      return
    }
    if (current.kind === 'conversation') {
      showConversation(current)
      return
    }
    if (current.kind === 'variation') {
      showVariation(current)
      return
    }
    card.dataset.direction = current.direction
    const heading = document.createElement('p')
    heading.className = 'flashcards-direction'
    heading.textContent = current.direction === 'de-en' ? 'German → English' : 'English → German'
    const prompt = promptElement(current.prompt, current.promptLang)
    card.append(heading, prompt, ...slot())

    const field = renderTypedAnswer(card, {
      accepted: current.accepted,
      label: current.direction === 'de-en' ? 'Type the English' : 'Type the German (nouns with der, die or das)',
      lang: current.answerLang,
      matcher: opts.matcher,
      reviewCorrect: true,
      now: opts.now,
      onResult: (result) => onResult(current, result, current.answerLang, current.direction === 'de-en' ? prompt : field.feedback),
    })
    // So a screen reader announces the word being asked when focus lands on the field.
    field.input.setAttribute('aria-describedby', prompt.id)
    field.input.focus()
  }

  /** The reaction slot, if any, to place just above the answer input. */
  function slot(): HTMLElement[] {
    return opts.reactionSlot ? [opts.reactionSlot] : []
  }

  function promptElement(text: string, lang?: string): HTMLElement {
    const prompt = document.createElement('p')
    prompt.className = 'flashcards-prompt'
    prompt.id = `flashcards-prompt-${++nextPromptId}`
    if (lang) prompt.lang = lang
    prompt.textContent = text
    return prompt
  }

  /** A grammar variation, asked in the typed-answer field as in its pattern lesson. */
  function showVariation(current: VariationCard) {
    delete card.dataset.direction
    const heading = document.createElement('p')
    heading.className = 'flashcards-direction'
    heading.textContent = 'Grammar'
    const prompt = promptElement(current.prompt)
    card.append(heading, prompt, ...slot())
    const field = renderTypedAnswer(card, {
      accepted: current.accepted,
      label: 'Type it in German',
      lang: 'de',
      matcher: opts.matcher,
      reviewCorrect: true,
      now: opts.now,
      onResult: (result) => onResult(current, result, 'de'),
    })
    field.input.setAttribute('aria-describedby', prompt.id)
    field.input.focus()
  }

  /**
   * A conversation prompt on its own: the conversation renderer asks it and the learner grades
   * their reply. Missed comes back later, like a wrong typed answer; the grading screen has
   * already shown the model answers, so the next card follows straight away.
   */
  function showConversation(current: ConversationCard) {
    delete card.dataset.direction
    let answer: ConversationAnswer | undefined
    renderConversation(card, {
      // Without its branches, the prompt ends the conversation once graded.
      nodes: [{ ...current.node, replies: undefined }],
      startId: current.node.id,
      ...opts.conversation,
      reportProgress: false,
      now: opts.now,
      onAnswer: (a) => {
        answer = a
      },
      onComplete: () => {
        if (!answer) return
        const correct = answer.grade !== 'missed'
        opts.onAnswer?.({
          card: current,
          conversation: answer,
          result: {
            outcome: correct ? 'correct' : 'wrong',
            input: answer.reply.kind === 'typed' ? answer.reply.text : '',
            answer: current.node.modelAnswers[0],
            responseMs: answer.responseMs,
          },
        })
        status.textContent = correct ? 'Reply graded.' : 'Reply graded Missed: it will come back.'
        next(correct)
      },
    })
  }

  /** Scoring is recorded immediately. A reveal gives the learner time to read before advancing. */
  function onResult(current: SessionCard, result: TypedAnswerResult, answerLang: string, wordDisplay?: HTMLElement) {
    opts.onAnswer?.({ card: current, result })
    const correct = result.outcome === 'correct'
    const reference = current.kind === 'intro' || current.kind === 'typed' ? current.reference : undefined
    // First exposure already offers the information by the prompt.
    const info = current.kind === 'typed' ? reference?.wordInfo : undefined
    const showParts = reference?.parts && (!correct || Boolean(info))

    status.textContent = ''
    pendingGrade = correct
    const cont = document.createElement('button')
    cont.type = 'button'
    cont.className = 'flashcards-continue'
    cont.textContent = 'Continue'
    cont.addEventListener('click', () => {
      if (pendingGrade !== undefined) next(pendingGrade)
    })

    let focus: HTMLElement | undefined
    if (showParts && reference && wordDisplay) {
      reveal = new AbortController()
      const word = renderGermanWord(document, reference, undefined, reveal.signal)
      if (answerLang === 'en') {
        wordDisplay.replaceChildren(word)
      } else {
        const answer = wordDisplay.querySelector('strong') ?? document.createElement('strong')
        answer.lang = 'de'
        if (result.answer === germanForm(reference)) answer.replaceChildren(word)
        else answer.replaceChildren(result.answer, ' · ', word)
        if (!answer.parentNode) wordDisplay.append(' ', answer)
      }
      wordDisplay.tabIndex = -1
      focus = wordDisplay
    }
    if (reference && info) {
      const disclosure = renderWordInfoDisclosure(document, germanForm(reference), info)
      card.append(disclosure)
      // Tab reaches the info button. Enter on the group still advances the scored card.
      disclosure.tabIndex = -1
      focus ??= disclosure
    }
    card.append(cont)
    if (current.kind === 'intro') focus ??= cont
    // Keep the feedback readable and clear the bottom tab bar for Continue.
    const scrollToContinue = correct || Boolean(showParts)
    focus?.focus({ preventScroll: scrollToContinue })
    if (scrollToContinue) cont.scrollIntoView({ block: 'nearest' })
  }

  /** Introduce a new term before starting its first-exposure choice or its timer. */
  function showIntro(current: IntroCard) {
    delete card.dataset.direction
    const info = current.reference?.wordInfo
    if (!info) {
      showIntroQuestion(current)
      return
    }

    const panel = renderWordInfo(document, current.prompt, info)
    panel.tabIndex = -1
    const start = document.createElement('button')
    start.type = 'button'
    start.className = 'flashcards-continue'
    start.textContent = 'Continue'
    start.addEventListener('click', () => {
      card.replaceChildren()
      showIntroQuestion(current)
    }, { once: true })
    card.append(panel, start)
    panel.focus()
  }

  /** First exposure: the German with audio, and a choice of English meanings. */
  function showIntroQuestion(current: IntroCard) {
    const heading = document.createElement('p')
    heading.className = 'flashcards-direction'
    heading.textContent = 'New word'
    const prompt = promptElement(current.prompt, 'de')
    const word = { audioId: current.audioId, text: current.spoken ?? current.prompt }
    const listen = document.createElement('button')
    listen.type = 'button'
    listen.className = 'flashcards-listen'
    listen.textContent = 'Listen again'
    listen.addEventListener('click', () => playAudio(word))
    card.append(heading, prompt)
    if (current.reference?.wordInfo) {
      card.append(renderWordInfoDisclosure(document, current.prompt, current.reference.wordInfo))
    }
    card.append(listen, ...slot())

    const choice = renderMultipleChoice(card, {
      options: current.options,
      answer: current.answer,
      label: 'Choose the English',
      lang: 'en',
      now: opts.now,
      onResult: (result) => onResult(current, result, 'en', prompt),
    })
    choice.root.setAttribute('aria-describedby', prompt.id)
    choice.buttons[0]?.focus()
    playAudio(word)
  }

  show()
  return {
    root, queue, dispose: clearReveal,
    pause() {
      clearReveal()
      if (pendingGrade !== undefined) queue.answer(pendingGrade)
      pendingGrade = undefined
    },
  }
}
