import { describe, expect, it } from 'vitest'
import type { ReviewSchedule, Writable } from '../learner/repository'
import { dueCount, INITIAL_EASE, recordReview } from '../learner/scheduler'
import { addToReview, isInDeck, reviewCardIds, type DeckRepository } from './deck'
import type { LearnerRepository } from '../learner/repository'

class MemoryDeck implements DeckRepository {
  reviews = new Map<string, ReviewSchedule>()
  async listReviews() {
    return [...this.reviews.values()]
  }
  async getReview(id: string) {
    return this.reviews.get(id)
  }
  async putReview(r: Writable<ReviewSchedule>) {
    const record = { ...r, updatedAt: 1 }
    this.reviews.set(r.id, record)
    return record
  }
  async listDueReviews(now: number) {
    return [...this.reviews.values()].filter((r) => r.due <= now)
  }
}

const NOW = Date.UTC(2026, 11, 1, 9)

describe('Add to review', () => {
  it('uses the flashcard lesson card ids, one per direction', () => {
    expect(reviewCardIds('vocab.pfoertner')).toEqual(['vocab.pfoertner:de-en', 'vocab.pfoertner:en-de'])
  })

  it('puts both cards in the deck, due now, so they count as due reviews', async () => {
    const repo = new MemoryDeck()
    const added = await addToReview(repo, 'vocab.pfoertner', NOW)
    expect(added.map((r) => r.id)).toEqual(['vocab.pfoertner:de-en', 'vocab.pfoertner:en-de'])
    for (const r of added) {
      expect(r).toMatchObject({ due: NOW, reps: 0, lapses: 0, params: { ease: INITIAL_EASE, intervalDays: 0 } })
      expect(r.lastReviewedAt).toBeUndefined()
    }
    expect(await dueCount(repo, NOW)).toBe(2)
    expect(isInDeck('vocab.pfoertner', new Set(repo.reviews.keys()))).toBe(true)
  })

  it('keeps the schedule of cards already in the deck', async () => {
    const repo = new MemoryDeck()
    await repo.putReview({ id: 'vocab.pfoertner:de-en', due: NOW + 6e8, reps: 2, lapses: 0, params: { ease: 2.5, intervalDays: 6 } })
    expect(isInDeck('vocab.pfoertner', new Set(repo.reviews.keys()))).toBe(false)
    const added = await addToReview(repo, 'vocab.pfoertner', NOW)
    expect(added.map((r) => r.id)).toEqual(['vocab.pfoertner:en-de'])
    expect(repo.reviews.get('vocab.pfoertner:de-en')?.reps).toBe(2)
    expect(await addToReview(repo, 'vocab.pfoertner', NOW)).toEqual([])
  })

  it('schedules an added card like any other once it is reviewed', async () => {
    const repo = new MemoryDeck()
    await addToReview(repo, 'vocab.pfoertner', NOW)
    const learner = Object.assign(repo, { addAttempt: async () => undefined }) as unknown as LearnerRepository
    const next = await recordReview(learner, 'vocab.pfoertner:de-en', {
      itemId: 'vocab.pfoertner',
      exerciseType: 'flashcard-de-en',
      correct: true,
      responseMs: 1000,
      at: NOW,
    })
    expect(next).toMatchObject({ reps: 1, params: { intervalDays: 1 } })
  })
})
