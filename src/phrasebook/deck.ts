/**
 * "Add to review" from the phrasebook: puts a vocab item's review cards (one per
 * direction, the same cards flashcard lessons schedule) into the learner's SRS deck.
 */
import { cardId, DIRECTIONS } from '../learn/flashcards'
import type { LearnerRepository, ReviewSchedule } from '../learner/repository'
import { INITIAL_EASE } from '../learner/scheduler'

export type DeckRepository = Pick<LearnerRepository, 'listReviews' | 'getReview' | 'putReview'>

/** The review card ids for a vocab item. */
export const reviewCardIds = (itemId: string): string[] => DIRECTIONS.map((d) => cardId(itemId, d))

/** Whether every card of the item is already in the deck, given the ids of scheduled cards. */
export function isInDeck(itemId: string, scheduled: ReadonlySet<string>): boolean {
  return reviewCardIds(itemId).every((id) => scheduled.has(id))
}

/**
 * Adds the item's cards to the deck, due at `now`, so they count among today's reviews.
 * Cards already in the deck keep their schedule. Returns the cards added.
 */
export async function addToReview(
  repo: Pick<LearnerRepository, 'getReview' | 'putReview'>,
  itemId: string,
  now: number,
): Promise<ReviewSchedule[]> {
  const added: ReviewSchedule[] = []
  for (const id of reviewCardIds(itemId)) {
    if (await repo.getReview(id)) continue
    added.push(await repo.putReview({ id, due: now, reps: 0, lapses: 0, params: { ease: INITIAL_EASE, intervalDays: 0 } }))
  }
  return added
}
