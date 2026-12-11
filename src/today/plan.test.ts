import { describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import { NO_PLAYER_TYPE } from '../learn/playable.test-support'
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
const DAY = 24 * HOUR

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

  it('offers story lessons in course order, now they can be played (#32)', () => {
    const withStory: Pick<ContentBundle, 'tracks' | 'lessons'> = {
      tracks: [{ id: 'a', title: 'A', lessonIds: ['a.1', 'a.story', 'a.2'] }],
      lessons: [
        { id: 'a.1', title: 'A one', type: 'vocab', itemIds: ['x'] },
        { id: 'a.story', title: 'A story', type: 'story', itemIds: ['x'] },
        { id: 'a.2', title: 'A two', type: 'grammar', itemIds: ['x'] },
      ],
    }
    const progress = [{ id: 'a.1', status: 'completed' as const, completedAt: 1 }]
    expect(planToday(withStory, progress, 0, NOON).nextLesson).toMatchObject({ lesson: { id: 'a.story' } })
    const rest = [...progress, { id: 'a.story', status: 'completed' as const, completedAt: 1 }]
    expect(planToday(withStory, rest, 0, NOON).nextLesson).toMatchObject({ lesson: { id: 'a.2' } })
  })

  it('moves on to the next track when a track ends with a lesson that has no player', () => {
    const unplayableLast: Pick<ContentBundle, 'tracks' | 'lessons'> = {
      tracks: [
        { id: 'a', title: 'A', lessonIds: ['a.1', 'a.score'] },
        { id: 'b', title: 'B', lessonIds: ['b.1', 'b.score'] },
      ],
      lessons: [
        { id: 'a.1', title: 'A one', type: 'vocab', itemIds: ['x'] },
        { id: 'a.score', title: 'A score', type: NO_PLAYER_TYPE, itemIds: ['x'] },
        { id: 'b.1', title: 'B one', type: 'conversation', itemIds: ['x'] },
        { id: 'b.score', title: 'B score', type: NO_PLAYER_TYPE, itemIds: ['x'] },
      ],
    }
    expect(planToday(unplayableLast, [], 0, NOON).nextLesson).toMatchObject({ lesson: { id: 'a.1' } })
    // Even a lesson with no player that was somehow marked started isn't offered.
    const progress = [
      { id: 'a.1', status: 'completed' as const, completedAt: 1 },
      { id: 'a.score', status: 'started' as const },
    ]
    expect(planToday(unplayableLast, progress, 0, NOON).nextLesson).toMatchObject({ track: { id: 'b' }, lesson: { id: 'b.1' } })
    const all = [...progress, { id: 'b.1', status: 'completed' as const, completedAt: 1 }]
    expect(planToday(unplayableLast, all, 0, NOON).nextLesson).toBeNull()
  })

  it('has no next lesson when the course is done', () => {
    const progress = ['a.1', 'a.2', 'b.1'].map((id) => ({ id, status: 'completed' as const, completedAt: 1 }))
    expect(planToday(content, progress, 0, NOON).nextLesson).toBeNull()
  })

  it('counts a lesson toward today’s session only if it was completed today (local time)', () => {
    const drills = [{ id: 'listening', title: 'Listening drill' }]
    // With one lesson done today the session is level: lesson, then a drill, so a drill is next.
    const first = (completedAt: number) =>
      planToday(content, [{ id: 'b.1', status: 'completed', completedAt }], 0, NOON, { drills }).session.steps[0].kind
    expect(first(startOfDay(NOON))).toBe('speed')
    expect(first(NOON - HOUR)).toBe('speed')
    expect(first(endOfDay(NOON))).toBe('lesson')
    expect(first(startOfDay(NOON) - 1)).toBe('lesson')
  })

  it('warms up with the reviews due, then plays the lessons left in course order', () => {
    const plan = planToday(content, [{ id: 'a.1', status: 'completed', completedAt: 1 }], 3, NOON)
    expect(plan.reviewsDue).toBe(3)
    expect(plan.session.steps.map((s) => [s.kind, s.title])).toEqual([
      ['reviews', 'Reviews'],
      ['lesson', 'A two'],
      ['lesson', 'B one'],
    ])
    expect(plan.session.steps[1]).toMatchObject({ detail: 'Lesson · A', href: '#/syllabus/a.2' })
  })

  it('measures the day in minutes against the daily minutes setting', () => {
    expect(planToday(content, [], 0, NOON).session).toMatchObject({ minutesDone: 0, minutesTarget: 30, reached: false })
    expect(planToday(content, [], 0, NOON, { dailyMinutes: 15, minutesToday: 16 }).session).toMatchObject({
      minutesDone: 16,
      minutesTarget: 15,
      reached: true,
    })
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
