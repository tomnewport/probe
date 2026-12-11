/**
 * Review sessions: the cards the scheduler says are due, asked with the lesson renderers and
 * rescheduled through `recordReview` as each one is answered.
 */
import type { ContentBundle } from '../content/schema'
import type { LearnerRepository, ReviewSchedule } from '../learner/repository'
import { recordReview } from '../learner/scheduler'
import { buildCards, renderFlashcardLesson, type ConversationCard, type Direction, type Flashcard, type FlashcardQueue, type SessionCard } from '../learn/flashcards'
import { flashcardAttempt } from '../learn/lesson-player'
import { buildVariationCards, type VariationCard } from '../learn/pattern-variation'
import type { ConversationOptions } from '../learn/conversation'

/** Most cards one session asks; the rest stay due for the next session. */
export const REVIEW_SESSION_CAP = 20

/** The content a review card can come from. */
export type ReviewContent = Pick<ContentBundle, 'vocab' | 'grammar' | 'conversations'>

/** A card a review session asks. */
export type ReviewCard = Flashcard | VariationCard | ConversationCard

const DIRECTION = /:(de-en|en-de)$/

/**
 * The card for a review card id, built from the content as its lesson builds it:
 * `<vocab id>:de-en` or `:en-de` is a typed flashcard in that direction,
 * `<pattern id>:<variation id>` a grammar variation and a conversation node's id that prompt.
 * Undefined when the content no longer has the card.
 */
export function reviewCard(cardId: string, content: ReviewContent): ReviewCard | undefined {
  const direction = DIRECTION.exec(cardId)?.[1] as Direction | undefined
  if (direction) {
    const item = content.vocab.find((v) => v.id === cardId.slice(0, -direction.length - 1))
    if (item) return buildCards([item]).find((c) => c.direction === direction)
  }
  for (const pattern of content.grammar) {
    if (!cardId.startsWith(`${pattern.id}:`)) continue
    const card = buildVariationCards(pattern).find((c) => c.id === cardId)
    if (card) return card
  }
  const node = content.conversations.find((n) => n.id === cardId)
  if (node) return { kind: 'conversation', id: node.id, itemId: node.id, node }
  return undefined
}

/**
 * The cards a session asks, from the schedules due: most overdue first (by `due`, then id, so
 * the order is stable), skipping cards the content no longer has, at most `cap` of them.
 */
export function pickReviewCards(
  due: readonly Pick<ReviewSchedule, 'id' | 'due'>[],
  content: ReviewContent,
  cap = REVIEW_SESSION_CAP,
): ReviewCard[] {
  const ordered = [...due].sort((a, b) => a.due - b.due || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const cards: ReviewCard[] = []
  for (const { id } of ordered) {
    if (cards.length >= cap) break
    const card = reviewCard(id, content)
    if (card) cards.push(card)
  }
  return cards
}

/** What a review session reads and writes. */
export type ReviewRepository = Pick<LearnerRepository, 'listDueReviews' | 'addAttempt' | 'getReview' | 'putReview'>

export interface ReviewSessionOptions {
  /** Where the cards are asked. */
  root: HTMLElement
  content: ReviewContent
  repo: ReviewRepository
  /** Speaker names, prompt audio and recording for conversation prompts. */
  conversation?: Pick<ConversationOptions, 'cast' | 'playPrompt' | 'recorder' | 'transcriber' | 'speechNotice' | 'checkGrammar'>
  cap?: number
  /** Resume a session interrupted by in-app navigation. */
  resume?: ReviewSessionProgress
  /** Epoch ms clock: which cards are due, and when each answer was given. */
  now?: () => number
  /** Called once every card asked has been answered correctly and every answer is saved. */
  onComplete?: (result: ReviewResult) => void
}

export interface ReviewResult {
  /** Cards cleared in the session (each answered correctly in the end). */
  reviewed: number
}

export interface ReviewSession {
  /** The cards asked, in order; empty when nothing is due. */
  cards: readonly SessionCard[]
  /** Resolves when the last answer is saved, or straight away when nothing is due. */
  finished: Promise<ReviewResult>
  /** Ignores anything still running; answers already given stay saved. */
  dispose(): void
  /** Keeps the remaining cards in order and carries outstanding writes into the resumed session. */
  pause(): ReviewSessionProgress | undefined
}

export interface ReviewSessionProgress {
  cards: readonly SessionCard[]
  queue: FlashcardQueue<SessionCard>
  writes: Promise<unknown>
}

/**
 * Starts a review session: reads the cards due at `now()`, picks the session's cards and asks
 * them in `root` with the flashcard renderer. Each answer is saved straight away, in order,
 * through `recordReview`, so it reschedules the card and leaving mid-session keeps it. A missed
 * card comes back later in the session, as in lessons.
 */
export async function startReviewSession(opts: ReviewSessionOptions): Promise<ReviewSession> {
  const now = opts.now ?? Date.now
  const { repo } = opts
  const cards = opts.resume?.cards ?? pickReviewCards(await repo.listDueReviews(now()), opts.content, opts.cap)
  let disposed = false
  if (cards.length === 0) return { cards, finished: Promise.resolve({ reviewed: 0 }), dispose() {}, pause: () => undefined }

  // Writes run one after another, so a card's schedule is read after its previous write.
  let writes: Promise<unknown> = opts.resume?.writes ?? Promise.resolve()
  let resolveFinished: (result: ReviewResult) => void = () => {}
  const finished = new Promise<ReviewResult>((resolve) => (resolveFinished = resolve))

  const lesson = renderFlashcardLesson(opts.root, {
    cards,
    queue: opts.resume?.queue,
    doneText: 'Every card answered correctly.',
    conversation: opts.conversation,
    onAnswer: (answer) => {
      const { cardId, attempt } = flashcardAttempt(answer, now())
      writes = writes
        .then(() => recordReview(repo, cardId, attempt))
        .catch((error: unknown) => console.warn('Could not save a review answer', error))
    },
    onComplete: () => {
      void writes.then(() => {
        const result = { reviewed: cards.length }
        resolveFinished(result)
        if (!disposed) opts.onComplete?.(result)
      })
    },
  })

  return {
    cards,
    finished,
    dispose() {
      disposed = true
      lesson.dispose()
    },
    pause() {
      disposed = true
      lesson.pause()
      lesson.root.querySelectorAll('audio').forEach((audio) => audio.pause())
      lesson.root.remove()
      return { cards, queue: lesson.queue, writes }
    },
  }
}
