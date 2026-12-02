/**
 * Spaced-repetition scheduler for reviews, using SM-2.
 *
 * Why SM-2 rather than FSRS: attempts record only right or wrong (plus a
 * response time), not a 1-4 rating, and there is no review history yet to fit
 * FSRS weights to. SM-2 needs neither, is deterministic and easy to test, and
 * its numbers fit `ReviewSchedule` (`reps`, `lapses`, and `ease` and
 * `intervalDays` in `params`). A later move to FSRS can replay the stored
 * attempts into new `params` without a schema change.
 *
 * SM-2 grades answers from 0 to 5. A correct answer is graded `CORRECT_QUALITY`
 * (4, "correct after some thought": ease unchanged) and a wrong one
 * `WRONG_QUALITY` (2: ease drops by 0.32, to at least `MIN_EASE`).
 *
 * - Correct: `reps` goes up. The interval is 1 day for the first success, 6
 *   days for the second, and then the previous interval times the ease,
 *   rounded to whole days.
 * - Wrong: `reps` goes back to 0 and the card is due again straight away, so
 *   it counts as due until it is answered correctly. If the card had been
 *   learned (`reps > 0`), it is a lapse. A card that is already relearning
 *   (missed and not yet answered correctly) keeps its ease when missed again,
 *   so recycling it within a session counts as one forgetting, not several.
 *
 * Every function takes the time as an argument (epoch ms), so nothing here
 * reads the clock.
 */
import type { LearnerRepository, NewAttempt, ReviewSchedule, Writable } from './repository'

export const DAY_MS = 24 * 60 * 60 * 1000
export const INITIAL_EASE = 2.5
export const MIN_EASE = 1.3
export const CORRECT_QUALITY = 4
export const WRONG_QUALITY = 2

/**
 * Exercise type of the first-exposure multiple-choice card (#24). Choosing the
 * meaning from options is recognition, not recall, so it never schedules a
 * review.
 */
export const FIRST_EXPOSURE_EXERCISE = 'first-exposure'

/** Exercise types whose attempts are recorded but don't affect scheduling. */
export const NON_RECALL_EXERCISES: ReadonlySet<string> = new Set([FIRST_EXPOSURE_EXERCISE])

/** Whether an attempt at this kind of exercise counts as a recall for scheduling. */
export function countsAsRecall(exerciseType: string): boolean {
  return !NON_RECALL_EXERCISES.has(exerciseType)
}

/** SM-2 ease update for an answer of quality `q` (0-5). */
function nextEase(ease: number, q: number): number {
  const updated = ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))
  return Math.max(MIN_EASE, Math.round(updated * 100) / 100)
}

/**
 * The schedule for card `id` after one review at `at`. `prev` is the card's
 * current schedule, or undefined for a card never reviewed.
 */
export function scheduleReview(
  id: string,
  prev: Pick<ReviewSchedule, 'reps' | 'lapses' | 'params'> | undefined,
  correct: boolean,
  at: number,
): Writable<ReviewSchedule> {
  const reps = prev?.reps ?? 0
  const lapses = prev?.lapses ?? 0
  const ease = prev?.params.ease ?? INITIAL_EASE
  const interval = prev?.params.intervalDays ?? 0

  if (!correct) {
    // Already relearning (missed, not yet answered correctly): don't lower the ease again.
    const relearning = prev !== undefined && reps === 0 && interval === 0
    return {
      id,
      due: at,
      lastReviewedAt: at,
      reps: 0,
      lapses: reps > 0 ? lapses + 1 : lapses,
      params: { ease: relearning ? ease : nextEase(ease, WRONG_QUALITY), intervalDays: 0 },
    }
  }

  const intervalDays = reps === 0 ? 1 : reps === 1 ? 6 : Math.max(1, Math.round(interval * ease))
  return {
    id,
    due: at + intervalDays * DAY_MS,
    lastReviewedAt: at,
    reps: reps + 1,
    lapses,
    params: { ease: nextEase(ease, CORRECT_QUALITY), intervalDays },
  }
}

/**
 * Store an attempt at card `cardId` (e.g. `<item id>:de-en`) and, if it counts
 * as a recall, reschedule the card using the attempt's time. The stored
 * attempt records `cardId`, so the review history can be replayed per card.
 * Returns the new schedule, or undefined when the attempt doesn't affect
 * scheduling.
 */
export async function recordReview(
  repo: Pick<LearnerRepository, 'addAttempt' | 'getReview' | 'putReview'>,
  cardId: string,
  attempt: NewAttempt,
): Promise<ReviewSchedule | undefined> {
  await repo.addAttempt({ ...attempt, cardId })
  if (!countsAsRecall(attempt.exerciseType)) return undefined
  const prev = await repo.getReview(cardId)
  return repo.putReview(scheduleReview(cardId, prev, attempt.correct, attempt.at))
}

/** Number of cards due at `at` (`due <= at`). */
export function countDue(reviews: readonly Pick<ReviewSchedule, 'due'>[], at: number): number {
  return reviews.filter((r) => r.due <= at).length
}

/**
 * Number of reviews due at `now`, from stored state: the number the Today
 * screen shows. Items not yet introduced have no schedule and are not counted.
 */
export async function dueCount(repo: Pick<LearnerRepository, 'listDueReviews'>, now: number): Promise<number> {
  return (await repo.listDueReviews(now)).length
}
