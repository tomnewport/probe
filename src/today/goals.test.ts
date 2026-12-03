import { describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import { NO_PLAYER_TYPE } from '../learn/playable.test-support'
import {
  DEFAULT_DAILY_MINUTES,
  completedBefore,
  completedBetween,
  dailyMinutesFrom,
  dayNumber,
  drillBudget,
  goalDone,
  goalForDay,
  goalLabel,
  lessonBudget,
  listeningAnswers,
  readDailyMinutes,
} from './goals'

const lessons = (prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `${prefix}.${i + 1}`, title: `${prefix} ${i + 1}`, type: 'vocab' as const, itemIds: ['x'] }))

// Track a has 10 lessons, track b has 3.
const content: Pick<ContentBundle, 'tracks' | 'lessons'> = {
  tracks: [
    { id: 'a', title: 'Ankommen', lessonIds: lessons('a', 10).map((l) => l.id) },
    { id: 'b', title: 'Probe', lessonIds: lessons('b', 3).map((l) => l.id) },
  ],
  lessons: [...lessons('a', 10), ...lessons('b', 3)],
}

const DAY = 24 * 3600 * 1000
// 1 Dec 2026 is a lessons day, 2 Dec a listening day.
const LESSONS_DAY = new Date(2026, 11, 1, 12).getTime()
const LISTENING_DAY = LESSONS_DAY + DAY
const ids = (...xs: string[]) => new Set(xs)

describe('daily minutes', () => {
  it('defaults to 30 and ignores missing or invalid values', () => {
    expect(DEFAULT_DAILY_MINUTES).toBe(30)
    expect(dailyMinutesFrom(undefined)).toBe(30)
    expect(dailyMinutesFrom(null)).toBe(30)
    expect(dailyMinutesFrom('45')).toBe(30)
    expect(dailyMinutesFrom(0)).toBe(30)
    expect(dailyMinutesFrom(12.5)).toBe(30)
    expect(dailyMinutesFrom(45)).toBe(45)
    expect(dailyMinutesFrom(60)).toBe(60)
  })

  it('reads the stored setting', async () => {
    expect(await readDailyMinutes({ getSetting: async (key) => (key === 'dailyMinutes' ? 60 : undefined) })).toBe(60)
    expect(await readDailyMinutes({ getSetting: async () => undefined })).toBe(30)
  })

  it('sets how many lessons or drills fit in a day, at least one', () => {
    expect([15, 30, 45, 60].map(lessonBudget)).toEqual([3, 7, 11, 15])
    expect([15, 30, 45, 60].map(drillBudget)).toEqual([5, 10, 15, 20])
    expect(lessonBudget(1)).toBe(1)
    expect(drillBudget(1)).toBe(1)
  })
})

describe('goalForDay', () => {
  it('alternates lessons and listening by local calendar day', () => {
    const kinds = [0, 1, 2, 3].map((d) => goalForDay(content, ids(), 30, LESSONS_DAY + d * DAY).kind)
    expect(kinds).toEqual(['lessons', 'listening', 'lessons', 'listening'])
    expect(dayNumber(new Date(2026, 11, 1, 0, 0).getTime())).toBe(dayNumber(new Date(2026, 11, 1, 23, 59).getTime()))
    // Across a DST change (Europe and the US change in March), days still step by one.
    expect(dayNumber(new Date(2026, 2, 30, 12).getTime()) - dayNumber(new Date(2026, 2, 28, 12).getTime())).toBe(2)
  })

  it('sizes lessons and listening goals to the daily minutes', () => {
    expect(goalForDay(content, ids(), 30, LESSONS_DAY)).toEqual({ kind: 'lessons', target: 7 })
    expect(goalForDay(content, ids(), 45, LESSONS_DAY)).toEqual({ kind: 'lessons', target: 11 })
    expect(goalForDay(content, ids(), 30, LISTENING_DAY)).toEqual({ kind: 'listening', target: 10 })
    expect(goalForDay(content, ids(), 45, LISTENING_DAY)).toEqual({ kind: 'listening', target: 15 })
  })

  it('offers finishing a started track on a lessons day when its remaining lessons fit', () => {
    const doneA = (n: number) => ids(...content.tracks[0].lessonIds.slice(0, n))
    // 10 left, then 7 (fits in 30 minutes), then 1.
    expect(goalForDay(content, ids(), 30, LESSONS_DAY).kind).toBe('lessons')
    expect(goalForDay(content, doneA(2), 30, LESSONS_DAY)).toEqual({ kind: 'lessons', target: 7 })
    expect(goalForDay(content, doneA(3), 30, LESSONS_DAY)).toEqual({
      kind: 'module',
      target: 7,
      track: { id: 'a', title: 'Ankommen' },
    })
    // Never on a listening day.
    expect(goalForDay(content, doneA(3), 30, LISTENING_DAY).kind).toBe('listening')
    // A track not yet started isn't "close", however short.
    expect(goalForDay(content, doneA(10), 30, LESSONS_DAY)).toEqual({ kind: 'lessons', target: 3 })
    expect(goalForDay(content, ids(...doneA(10), 'b.1'), 30, LESSONS_DAY)).toMatchObject({
      kind: 'module',
      target: 2,
      track: { id: 'b' },
    })
  })

  it('offers finishing a track only when it fills at least half the day', () => {
    const doneA = (n: number) => ids(...content.tracks[0].lessonIds.slice(0, n))
    // 30 minutes is 7 lessons: 4 left in track a is enough.
    expect(goalForDay(content, doneA(6), 30, LESSONS_DAY)).toMatchObject({ kind: 'module', target: 4 })
    // 2 left is under half of the 5 the day can hold (all the course has left).
    expect(goalForDay(content, doneA(8), 30, LESSONS_DAY)).toEqual({ kind: 'lessons', target: 5 })
    // 1 lesson left in track a among 4 in the course: a lessons goal for all 4, not "Finish Ankommen".
    expect(goalForDay(content, doneA(9), 30, LESSONS_DAY)).toEqual({ kind: 'lessons', target: 4 })
    expect(goalForDay(content, doneA(9), 60, LESSONS_DAY)).toEqual({ kind: 'lessons', target: 4 })
    // When the track holds every lesson left, finishing it is the whole day's work.
    expect(goalForDay(content, ids(...doneA(10), 'b.1', 'b.2'), 60, LESSONS_DAY)).toMatchObject({
      kind: 'module',
      target: 1,
      track: { id: 'b' },
    })
  })

  it('never asks for more lessons than the course has left', () => {
    const doneA = (n: number) => ids(...content.tracks[0].lessonIds.slice(0, n))
    expect(goalForDay(content, doneA(10), 60, LESSONS_DAY)).toEqual({ kind: 'lessons', target: 3 })
    // 60 minutes is 15 lessons, but the course has 13.
    expect(goalForDay(content, ids(), 60, LESSONS_DAY)).toEqual({ kind: 'lessons', target: 13 })
    const small = { tracks: [content.tracks[1]], lessons: content.lessons.filter((l) => l.id.startsWith('b.')) }
    expect(goalForDay(small, ids(), 30, LESSONS_DAY)).toEqual({ kind: 'lessons', target: 3 })
  })

  it('counts only playable lessons, so no goal asks for a lesson that has no player', () => {
    // Track a: 4 vocab lessons then one with no player; track b: 2 vocab lessons and one with no player.
    const unplayable: Pick<ContentBundle, 'tracks' | 'lessons'> = {
      tracks: [
        { id: 'a', title: 'Ankommen', lessonIds: ['a.1', 'a.2', 'a.3', 'a.4', 'a.score'] },
        { id: 'b', title: 'Probe', lessonIds: ['b.1', 'b.2', 'b.score'] },
      ],
      lessons: [
        ...lessons('a', 4),
        { id: 'a.score', title: 'Score', type: NO_PLAYER_TYPE, itemIds: ['x'] },
        ...lessons('b', 2),
        { id: 'b.score', title: 'Score', type: NO_PLAYER_TYPE, itemIds: ['x'] },
      ],
    }
    // 6 playable lessons in all, under the 7 that fit in 30 minutes.
    expect(goalForDay(unplayable, ids(), 30, LESSONS_DAY)).toEqual({ kind: 'lessons', target: 6 })
    // "Finish Ankommen" asks for its 3 playable lessons left, not the one with no player.
    expect(goalForDay(unplayable, ids('a.1'), 15, LESSONS_DAY)).toEqual({
      kind: 'module',
      target: 3,
      track: { id: 'a', title: 'Ankommen' },
    })
    // Ankommen's playable lessons done: it is finished, so Probe is the goal.
    expect(goalForDay(unplayable, ids('a.1', 'a.2', 'a.3', 'a.4'), 30, LESSONS_DAY)).toEqual({ kind: 'lessons', target: 2 })
    expect(goalForDay(unplayable, ids('a.1', 'a.2', 'a.3', 'a.4', 'b.1'), 30, LESSONS_DAY)).toMatchObject({
      kind: 'module',
      target: 1,
      track: { id: 'b' },
    })
    // Every playable lesson done: back to listening rather than a goal that can't be met.
    expect(goalForDay(unplayable, ids('a.1', 'a.2', 'a.3', 'a.4', 'b.1', 'b.2'), 30, LESSONS_DAY).kind).toBe('listening')
  })

  it('falls back to listening once every lesson is done', () => {
    const all = ids(...content.lessons.map((l) => l.id))
    expect(goalForDay(content, all, 30, LESSONS_DAY)).toEqual({ kind: 'listening', target: 10 })
  })
})

describe('goalDone', () => {
  it('counts lessons completed today, capped at the target', () => {
    expect(goalDone({ kind: 'lessons', target: 2 }, content, ids('a.1'), 0)).toBe(1)
    expect(goalDone({ kind: 'lessons', target: 2 }, content, ids('a.1', 'b.1', 'b.2'), 0)).toBe(2)
  })

  it('counts whole listening drills from today’s answers', () => {
    expect(goalDone({ kind: 'listening', target: 10 }, content, ids(), 9)).toBe(0)
    expect(goalDone({ kind: 'listening', target: 10 }, content, ids(), 25)).toBe(2)
    expect(goalDone({ kind: 'listening', target: 1 }, content, ids(), 25)).toBe(1)
  })

  it('counts only the module’s lessons for a module goal', () => {
    const goal = { kind: 'module' as const, target: 2, track: { id: 'b', title: 'Probe' } }
    expect(goalDone(goal, content, ids('a.1', 'b.2'), 0)).toBe(1)
    expect(goalDone(goal, content, ids('b.2', 'b.3'), 0)).toBe(2)
  })
})

describe('helpers', () => {
  it('labels goals', () => {
    expect(goalLabel({ kind: 'lessons', target: 1 })).toBe('Learn 1 lesson')
    expect(goalLabel({ kind: 'lessons', target: 7 })).toBe('Learn 7 lessons')
    expect(goalLabel({ kind: 'listening', target: 1 })).toBe('Do 1 listening drill')
    expect(goalLabel({ kind: 'listening', target: 10 })).toBe('Do 10 listening drills')
    expect(goalLabel({ kind: 'module', target: 3, track: { id: 'b', title: 'Probe' } })).toBe('Finish Probe')
  })

  it('counts listening answers only', () => {
    expect(listeningAnswers([{ exerciseType: 'listening' }, { exerciseType: 'flashcard-de-en' }, { exerciseType: 'listening' }])).toBe(2)
  })

  it('splits completed lessons by time', () => {
    const progress = [
      { id: 'a.1', status: 'completed' as const, completedAt: 100 },
      { id: 'a.2', status: 'completed' as const, completedAt: 200 },
      { id: 'a.3', status: 'completed' as const },
      { id: 'a.4', status: 'started' as const },
    ]
    expect(completedBefore(progress, 200)).toEqual(ids('a.1', 'a.3'))
    expect(completedBetween(progress, 150, 250)).toEqual(ids('a.2'))
  })
})
