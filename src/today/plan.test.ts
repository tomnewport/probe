import { describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import { endOfDay, planToday, startOfDay } from './plan'

const content: Pick<ContentBundle, 'tracks' | 'lessons'> = {
  tracks: [
    { id: 'a', title: 'A', lessonIds: ['a.1', 'a.2'] },
    { id: 'b', title: 'B', lessonIds: ['b.1'] },
  ],
  lessons: [
    { id: 'a.1', title: 'A one', type: 'vocab', itemIds: ['x'] },
    { id: 'a.2', title: 'A two', type: 'conversation', itemIds: ['x'] },
    { id: 'b.1', title: 'B one', type: 'grammar', itemIds: ['x'] },
  ],
}

// Noon, local time, on a fixed day.
const NOON = new Date(2026, 10, 30, 12).getTime()
const HOUR = 60 * 60 * 1000

describe('planToday', () => {
  it('offers the first lesson in course order when nothing is done', () => {
    const plan = planToday(content, [], 0, NOON)
    expect(plan.nextLesson).toMatchObject({ track: { id: 'a' }, lesson: { id: 'a.1' }, status: 'not-started' })
  })

  it('skips completed lessons, across tracks, and keeps an in-progress one', () => {
    expect(planToday(content, [{ id: 'a.1', status: 'completed', completedAt: 1 }], 0, NOON).nextLesson).toMatchObject({
      lesson: { id: 'a.2' },
      status: 'not-started',
    })
    const progress = [
      { id: 'a.1', status: 'completed' as const, completedAt: 1 },
      { id: 'a.2', status: 'completed' as const, completedAt: 1 },
      { id: 'b.1', status: 'started' as const },
    ]
    expect(planToday(content, progress, 0, NOON).nextLesson).toMatchObject({
      track: { id: 'b' },
      lesson: { id: 'b.1' },
      status: 'started',
    })
  })

  it('has no next lesson when the course is done', () => {
    const progress = ['a.1', 'a.2', 'b.1'].map((id) => ({ id, status: 'completed' as const, completedAt: 1 }))
    expect(planToday(content, progress, 0, NOON).nextLesson).toBeNull()
  })

  it('counts a lesson toward the goal only if it was completed today (local time)', () => {
    const at = (completedAt: number) =>
      planToday(content, [{ id: 'a.1', status: 'completed', completedAt }], 0, NOON).goal.lessonDone
    expect(at(startOfDay(NOON))).toBe(true)
    expect(at(NOON - HOUR)).toBe(true)
    expect(at(startOfDay(NOON) - 1)).toBe(false)
    expect(at(endOfDay(NOON))).toBe(false)
    expect(planToday(content, [{ id: 'a.1', status: 'started' }], 0, NOON).goal.lessonDone).toBe(false)
  })

  it('treats due reviews as cleared only when none are due', () => {
    expect(planToday(content, [], 0, NOON)).toMatchObject({ reviewsDue: 0, goal: { reviewsCleared: true } })
    expect(planToday(content, [], 3, NOON)).toMatchObject({ reviewsDue: 3, goal: { reviewsCleared: false } })
  })

  it('sizes the interim goal as one lesson plus clearing due reviews', () => {
    expect(planToday(content, [], 2, NOON).goal).toEqual({ lessonDone: false, reviewsCleared: false, done: 0, total: 2 })
    expect(planToday(content, [], 0, NOON).goal).toMatchObject({ done: 1, total: 2 })
    const done = [{ id: 'a.1', status: 'completed' as const, completedAt: NOON - HOUR }]
    expect(planToday(content, done, 0, NOON).goal).toMatchObject({ done: 2, total: 2 })
  })
})

describe('day boundaries', () => {
  it('are local midnights around the given time', () => {
    expect(new Date(startOfDay(NOON)).getHours()).toBe(0)
    expect(new Date(startOfDay(NOON)).getDate()).toBe(30)
    expect(new Date(endOfDay(NOON)).getDate()).toBe(1)
    expect(new Date(endOfDay(NOON)).getHours()).toBe(0)
  })
})
