import { describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import type { Attempt, Progress } from '../learner/repository'
import { NO_PLAYER_TYPE } from '../learn/playable.test-support'
import {
  PLAN_DAYS,
  addDays,
  dayLabel,
  planDays,
  planText,
  retroText,
  titleList,
  type DayEntry,
  type PlannedDay,
} from './days'
import { planToday } from './plan'

// Track A has six lessons, track B four (one a story, one of a type with no player).
const content: Pick<ContentBundle, 'tracks' | 'lessons'> = {
  tracks: [
    { id: 'a', title: 'A', lessonIds: ['a.1', 'a.2', 'a.3', 'a.4', 'a.5', 'a.6'] },
    { id: 'b', title: 'B', lessonIds: ['b.1', 'b.score', 'b.story', 'b.2'] },
  ],
  lessons: [
    ...[1, 2, 3, 4, 5, 6].map((n) => ({ id: `a.${n}`, title: `A${n}`, type: 'vocab' as const, itemIds: ['x'] })),
    { id: 'b.1', title: 'B1', type: 'vocab', itemIds: ['x'] },
    { id: 'b.score', title: 'B score', type: NO_PLAYER_TYPE, itemIds: ['x'] },
    { id: 'b.story', title: 'B story', type: 'story', itemIds: ['x'] },
    { id: 'b.2', title: 'B2', type: 'grammar', itemIds: ['x'] },
  ],
}

// Noon on Tue 1 Dec 2026, a lessons day; 2 Dec is a listening day, and so on alternately.
const NOON = new Date(2026, 11, 1, 12).getTime()
const HOUR = 3600 * 1000
// 8 minutes a day: two lessons, or two listening drills.
const MINUTES = 8

type P = Pick<Progress, 'id' | 'status' | 'completedAt'>
type A = Pick<Attempt, 'exerciseType' | 'at'>
const done = (id: string, at: number): P => ({ id, status: 'completed', completedAt: at })
const answers = (n: number, at: number, exerciseType = 'flashcard-de-en'): A[] =>
  Array.from({ length: n }, () => ({ exerciseType, at }))

function days(progress: P[], attempts: A[], now: number): DayEntry[] {
  const { goal } = planToday(content, progress, 0, now, { dailyMinutes: MINUTES })
  return planDays(content, progress, attempts, goal, MINUTES, now)
}
const plans = (entries: DayEntry[]) => entries.filter((e): e is PlannedDay => e.kind === 'plan')
const summary = (entries: DayEntry[]) =>
  entries.map((e) => `${dayLabel(e)}: ${e.kind === 'retro' ? retroText(e.done) : planText(e)}`)

describe('planDays', () => {
  it('plans today and the next four days, and no further', () => {
    const entries = days([], [], NOON)
    expect(entries).toHaveLength(PLAN_DAYS)
    expect(entries.map((e) => [e.kind, e.offset])).toEqual([0, 1, 2, 3, 4].map((o) => ['plan', o]))
    expect(entries.map((e) => e.day)).toEqual([0, 1, 2, 3, 4].map((o) => addDays(NOON, o)))
    expect(new Date(entries[4].day).getDate()).toBe(5)
  })

  it('plans lessons in course order, as if each day goes to plan, alternating with listening days', () => {
    expect(summary(days([], [], NOON))).toEqual([
      'Today: 2 lessons: A1, A2',
      'Tomorrow: 2 listening drills',
      'Thursday 3 Dec: 2 lessons: A3, A4',
      'Friday 4 Dec: 2 listening drills',
      // Track A is close to done by then, so the goal is to finish it.
      'Saturday 5 Dec: Finish A: A5, A6',
    ])
  })

  it('re-plans after a skipped day, with no penalty', () => {
    // Nothing done on 1 Dec or 2 Dec: on 3 Dec the plan starts where the learner is.
    const entries = days([], [], NOON + 2 * 24 * HOUR)
    expect(entries.every((e) => e.kind === 'plan')).toBe(true)
    expect(summary(entries)).toEqual([
      'Today: 2 lessons: A1, A2',
      'Tomorrow: 2 listening drills',
      'Saturday 5 Dec: 2 lessons: A3, A4',
      'Sunday 6 Dec: 2 listening drills',
      'Monday 7 Dec: Finish A: A5, A6',
    ])
  })

  it('re-plans when the learner falls behind: what is left moves on to the next days', () => {
    // Only one of the two lessons planned for 1 Dec was done.
    const progress = [done('a.1', NOON)]
    const sameDay = days(progress, answers(12, NOON), NOON + HOUR)
    expect(summary(sameDay).slice(0, 3)).toEqual([
      'Today: 1 more lesson: A2',
      'Tomorrow: 2 listening drills',
      'Thursday 3 Dec: 2 lessons: A3, A4',
    ])
    expect(plans(sameDay)[0].done).toEqual({ lessons: [{ id: 'a.1', title: 'A1' }], listeningDrills: 0, answers: 12 })

    // Two days later (a lessons day), the unfinished lesson is first on the plan.
    expect(summary(days(progress, answers(12, NOON), NOON + 2 * 24 * HOUR))).toEqual([
      'Tuesday 1 Dec: Completed A1 · 12 answers',
      'Today: 2 lessons: A2, A3',
      'Tomorrow: 2 listening drills',
      'Saturday 5 Dec: 2 lessons: A4, A5',
      'Sunday 6 Dec: 2 listening drills',
      'Monday 7 Dec: Finish A: A6',
    ])
  })

  it('shows a retro for each of the last five days with practice, and none for days without', () => {
    const now = NOON + 6 * 24 * HOUR // Mon 7 Dec
    const progress = [done('a.1', NOON), done('a.2', NOON + 3 * 24 * HOUR)]
    const attempts = [
      ...answers(10, NOON + HOUR), // 1 Dec: six days ago, beyond the retros
      ...answers(25, NOON + 5 * 24 * HOUR, 'listening'), // 6 Dec, yesterday
      ...answers(3, NOON + 5 * 24 * HOUR),
    ]
    const entries = days(progress, attempts, now)
    const retros = entries.filter((e) => e.kind === 'retro')
    expect(retros.map((e) => e.offset)).toEqual([-3, -1])
    expect(summary(retros)).toEqual(['Friday 4 Dec: Completed A2', 'Yesterday: 2 listening drills · 28 answers'])
    // Retros come first, then the five planned days.
    expect(entries.map((e) => e.offset)).toEqual([-3, -1, 0, 1, 2, 3, 4])
  })

  it('counts a lesson completed today in today’s retro and its goal, not in a plan', () => {
    const progress = [done('a.1', NOON - HOUR), done('a.2', NOON)]
    const [today, ...later] = plans(days(progress, [], NOON))
    expect(planText(today)).toBe('Nothing left on the plan')
    expect(retroText(today.done!)).toBe('Completed A1, A2')
    expect(later.flatMap((d) => d.lessons.map((l) => l.id))).not.toContain('a.1')
    expect(later[1].lessons.map((l) => l.id)).toEqual(['a.3', 'a.4'])
  })

  it('stops planning lessons when the course is done', () => {
    const progress = content.lessons.map((l) => done(l.id, NOON - 3 * 24 * HOUR))
    const entries = plans(days(progress, [], NOON))
    expect(entries.every((d) => d.goal.kind === 'listening' && d.lessons.length === 0)).toBe(true)
  })

  it('leaves lessons with no player out of the plan but lists one completed in a retro', () => {
    // Done long enough ago to be out of the retros.
    const progress = ['a.1', 'a.2', 'a.3', 'a.4', 'a.5', 'a.6', 'b.1', 'b.story'].map((id) => done(id, NOON - 10 * 24 * HOUR))
    const [today] = plans(days([...progress, done('b.score', NOON - 24 * HOUR)], [], NOON))
    expect(today.lessons.map((l) => l.id)).toEqual(['b.2'])
    const [retro] = days([...progress, done('b.score', NOON - 24 * HOUR)], [], NOON)
    expect(retro.kind === 'retro' && retroText(retro.done)).toBe('Completed B score')
  })

  it('plans story lessons in course order, now they can be played (#32)', () => {
    const progress = ['a.1', 'a.2', 'a.3', 'a.4', 'a.5', 'a.6', 'b.1'].map((id) => done(id, NOON - 10 * 24 * HOUR))
    const [today] = plans(days(progress, [], NOON))
    expect(today.lessons.map((l) => l.id)).toEqual(['b.story', 'b.2'])
  })
})

describe('text', () => {
  it('lists at most three titles', () => {
    const l = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `${i}`, title: `T${i}` }))
    expect(titleList(l(1))).toBe('T0')
    expect(titleList(l(3))).toBe('T0, T1, T2')
    expect(titleList(l(5))).toBe('T0, T1, T2 and 2 more')
  })

  it('names days relative to today, and others by weekday and date', () => {
    expect(dayLabel({ day: NOON, offset: 0 })).toBe('Today')
    expect(dayLabel({ day: NOON, offset: 1 })).toBe('Tomorrow')
    expect(dayLabel({ day: NOON, offset: -1 })).toBe('Yesterday')
    expect(dayLabel({ day: NOON, offset: 3 })).toBe('Tuesday 1 Dec')
  })

  it('words plans and retros', () => {
    const plan = (p: Partial<PlannedDay>): PlannedDay => ({
      kind: 'plan',
      day: NOON,
      offset: 2,
      goal: { kind: 'lessons', target: 1 },
      toDo: 1,
      lessons: [],
      ...p,
    })
    expect(planText(plan({}))).toBe('1 lesson')
    expect(planText(plan({ goal: { kind: 'listening', target: 3 }, toDo: 3 }))).toBe('3 listening drills')
    expect(planText(plan({ offset: 0, goal: { kind: 'listening', target: 3 }, toDo: 1 }))).toBe('1 more listening drill')
    expect(planText(plan({ goal: { kind: 'module', target: 1, track: { id: 'a', title: 'A' } } }))).toBe('Finish A')
    expect(retroText({ lessons: [], listeningDrills: 1, answers: 1 })).toBe('1 listening drill · 1 answer')
  })
})
