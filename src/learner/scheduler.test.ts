import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import { openLearnerRepository } from './idb'
import type { LearnerRepository, NewAttempt, ReviewSchedule, Writable } from './repository'
import {
  DAY_MS,
  FIRST_EXPOSURE_EXERCISE,
  INITIAL_EASE,
  MIN_EASE,
  countDue,
  countsAsRecall,
  dueCount,
  recordReview,
  scheduleReview,
} from './scheduler'

// Fixed clock: 30 Nov 2026, 09:00 UTC.
const T0 = Date.UTC(2026, 10, 30, 9)
const CARD = 'vocab.pfoertner:de-en'

/** Review a new card with the given answers, each given exactly when the previous schedule is due (so after a miss, at the same instant). */
function replay(answers: boolean[]): Writable<ReviewSchedule>[] {
  const out: Writable<ReviewSchedule>[] = []
  let prev: Writable<ReviewSchedule> | undefined
  let at = T0
  for (const correct of answers) {
    prev = scheduleReview(CARD, prev, correct, at)
    out.push(prev)
    at = prev.due
  }
  return out
}

describe('scheduleReview (SM-2)', () => {
  it('schedules a new card 1 day ahead after a correct answer', () => {
    expect(scheduleReview(CARD, undefined, true, T0)).toEqual({
      id: CARD,
      due: T0 + DAY_MS,
      lastReviewedAt: T0,
      reps: 1,
      lapses: 0,
      params: { ease: INITIAL_EASE, intervalDays: 1 },
    })
  })

  it('grows the interval 1, 6, then by the ease on each correct answer', () => {
    const steps = replay([true, true, true, true])
    expect(steps.map((s) => s.params.intervalDays)).toEqual([1, 6, 15, 38])
    expect(steps.map((s) => s.reps)).toEqual([1, 2, 3, 4])
    expect(steps[3].due).toBe(T0 + (1 + 6 + 15 + 38) * DAY_MS)
  })

  it('makes a wrong answer due straight away and lowers the ease', () => {
    const s = scheduleReview(CARD, undefined, false, T0)
    expect(s).toEqual({
      id: CARD,
      due: T0,
      lastReviewedAt: T0,
      reps: 0,
      lapses: 0, // never learned, so not a lapse
      params: { ease: 2.18, intervalDays: 0 },
    })
  })

  it('counts forgetting a learned card as a lapse and restarts its intervals', () => {
    const [, , forgotten, relearned] = replay([true, true, false, true])
    expect(forgotten).toMatchObject({ reps: 0, lapses: 1, params: { intervalDays: 0 } })
    expect(forgotten.due).toBe(forgotten.lastReviewedAt)
    expect(relearned).toMatchObject({ reps: 1, lapses: 1, params: { ease: 2.18, intervalDays: 1 } })
    expect(relearned.due).toBe(relearned.lastReviewedAt! + DAY_MS)
  })

  it('keeps the ease when a relearning card is missed again in the same session', () => {
    const steps = replay([false, false, false])
    expect(steps.map((s) => s.params.ease)).toEqual([2.18, 2.18, 2.18])
    expect(steps.map((s) => s.due)).toEqual([T0, T0, T0])

    const [, , forgotten, again, relearned] = replay([true, true, false, false, true])
    expect(forgotten).toMatchObject({ lapses: 1, params: { ease: 2.18 } })
    expect(again).toMatchObject({ reps: 0, lapses: 1, params: { ease: 2.18, intervalDays: 0 } })
    expect(relearned).toMatchObject({ reps: 1, lapses: 1, params: { ease: 2.18, intervalDays: 1 } })
  })

  it('never lets the ease fall below the minimum', () => {
    // Learned and forgotten repeatedly: each forgetting lowers the ease once.
    const steps = replay([false, true, false, true, false, true, false, true, false])
    const misses = steps.filter((_, i) => i % 2 === 0)
    expect(misses.map((s) => s.params.ease)).toEqual([2.18, 1.86, 1.54, MIN_EASE, MIN_EASE])

    const lowPrev = { reps: 3, lapses: 2, params: { ease: 1.35, intervalDays: 4 } }
    expect(scheduleReview(CARD, lowPrev, false, T0).params.ease).toBe(MIN_EASE)
  })

  it('schedules a hard card (lower ease) sooner than an easy one', () => {
    const easy = replay([true, true, true])[2]
    const hard = replay([false, true, true, true])[3]
    expect(hard.params.intervalDays).toBeLessThan(easy.params.intervalDays)
  })
})

describe('countsAsRecall', () => {
  it('excludes first-exposure multiple choice and includes typed cards', () => {
    expect(countsAsRecall(FIRST_EXPOSURE_EXERCISE)).toBe(false)
    expect(countsAsRecall('flashcard-de-en')).toBe(true)
    expect(countsAsRecall('flashcard-en-de')).toBe(true)
  })
})

describe('countDue', () => {
  it('counts cards due at or before the given time', () => {
    const reviews = [{ due: T0 - 1 }, { due: T0 }, { due: T0 + 1 }]
    expect(countDue(reviews, T0)).toBe(2)
    expect(countDue(reviews, T0 - 2)).toBe(0)
    expect(countDue([], T0)).toBe(0)
  })
})

describe('recordReview and dueCount (stored state)', () => {
  let repo: LearnerRepository
  let n = 0
  beforeEach(async () => {
    repo = await openLearnerRepository({
      factory: new IDBFactory(),
      now: () => T0,
      newId: () => `attempt-${++n}`,
    })
  })

  const attempt = (itemId: string, exerciseType: string, correct: boolean, at: number): NewAttempt => ({
    itemId,
    exerciseType,
    correct,
    responseMs: 1_500,
    at,
  })

  it('stores the attempt and schedules the card from the attempt time', async () => {
    const saved = await recordReview(repo, CARD, attempt('vocab.pfoertner', 'flashcard-de-en', true, T0))
    expect(saved).toMatchObject({ id: CARD, due: T0 + DAY_MS, reps: 1 })
    expect(await repo.getReview(CARD)).toEqual(saved)
    const attempts = await repo.listAttempts()
    expect(attempts).toHaveLength(1)
    expect(attempts[0]).toMatchObject({ itemId: 'vocab.pfoertner', exerciseType: 'flashcard-de-en', cardId: CARD })
  })

  it('builds on the stored schedule for later reviews', async () => {
    await recordReview(repo, CARD, attempt('vocab.pfoertner', 'flashcard-de-en', true, T0))
    const second = await recordReview(repo, CARD, attempt('vocab.pfoertner', 'flashcard-de-en', true, T0 + DAY_MS))
    expect(second).toMatchObject({ reps: 2, due: T0 + 7 * DAY_MS, params: { intervalDays: 6 } })
  })

  it('records first-exposure attempts without scheduling them as recall', async () => {
    const result = await recordReview(repo, CARD, attempt('vocab.pfoertner', FIRST_EXPOSURE_EXERCISE, true, T0))
    expect(result).toBeUndefined()
    expect(await repo.getReview(CARD)).toBeUndefined()
    expect(await repo.listAttempts()).toMatchObject([{ exerciseType: FIRST_EXPOSURE_EXERCISE, cardId: CARD }])
    expect(await dueCount(repo, T0 + 365 * DAY_MS)).toBe(0)
  })

  it('counts the reviews due at a given time', async () => {
    await recordReview(repo, 'vocab.pfoertner:de-en', attempt('vocab.pfoertner', 'flashcard-de-en', true, T0))
    await recordReview(repo, 'vocab.pfoertner:en-de', attempt('vocab.pfoertner', 'flashcard-en-de', false, T0))
    await recordReview(repo, 'vocab.probebuehne:de-en', attempt('vocab.probebuehne', 'flashcard-de-en', true, T0))
    await recordReview(repo, 'vocab.probebuehne:de-en', attempt('vocab.probebuehne', 'flashcard-de-en', true, T0 + DAY_MS))

    expect(await dueCount(repo, T0)).toBe(1) // the missed EN→DE card
    expect(await dueCount(repo, T0 + DAY_MS - 1)).toBe(1)
    expect(await dueCount(repo, T0 + DAY_MS)).toBe(2) // + pfoertner:de-en
    expect(await dueCount(repo, T0 + 7 * DAY_MS)).toBe(3) // + probebuehne:de-en (6 days after day 1)
    expect(await dueCount(repo, T0 + 7 * DAY_MS)).toBe(countDue(await repo.listReviews(), T0 + 7 * DAY_MS))
  })
})
