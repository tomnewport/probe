import { describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import { goalAction } from './next-action'
import { planToday, type TodayPlan } from './plan'

const content: Pick<ContentBundle, 'tracks' | 'lessons'> = {
  tracks: [
    { id: 'a', title: 'A', lessonIds: ['a.1', 'a.2', 'a.3'] },
    { id: 'b', title: 'B', lessonIds: ['b.1', 'b.2'] },
  ],
  lessons: [
    { id: 'a.1', title: 'A one', type: 'vocab', itemIds: ['x'] },
    { id: 'a.2', title: 'A two', type: 'conversation', itemIds: ['x'] },
    { id: 'a.3', title: 'A three', type: 'grammar', itemIds: ['x'] },
    { id: 'b.1', title: 'B one', type: 'grammar', itemIds: ['x'] },
    { id: 'b.2', title: 'B two', type: 'vocab', itemIds: ['x'] },
  ],
}

// Noon on 1 Dec 2026, a lessons day; the next day is a listening day.
const NOON = new Date(2026, 11, 1, 12).getTime()
const DAY = 24 * 3600 * 1000
const done = (id: string, completedAt = NOON - 1000) => ({ id, status: 'completed' as const, completedAt })

describe('goalAction (#175)', () => {
  it('starts the reviews, with the count, when the lessons are done and reviews remain', () => {
    const plan = planToday(content, [done('a.1')], 12, NOON, { dailyMinutes: 4 })
    expect(plan.goal).toMatchObject({ done: 1, total: 2 })
    expect(goalAction(plan)).toEqual({
      kind: 'reviews',
      label: 'Start reviews',
      name: 'Start reviews: 12 reviews due',
      href: '#/reviews',
      note: 'Reviews are the last step: 12 reviews due.',
    })
  })

  it('opens the next lesson first when lessons and reviews both remain, and says the reviews come after', () => {
    expect(goalAction(planToday(content, [], 1, NOON, { dailyMinutes: 8 }))).toEqual({
      kind: 'lesson',
      label: 'Start lesson',
      name: 'Start lesson: A one',
      href: '#/syllabus/a.1',
      note: '2 lessons left, then 1 review.',
    })
  })

  it('continues a lesson in progress', () => {
    const action = goalAction(planToday(content, [{ id: 'a.1', status: 'started' }], 0, NOON))
    expect(action).toMatchObject({ kind: 'lesson', label: 'Continue lesson', name: 'Continue lesson: A one', note: '5 lessons left.' })
  })

  it('opens the module’s next lesson for a module goal, not the course’s', () => {
    // B started yesterday with one lesson left, A untouched: the day's goal is to finish B.
    const plan = planToday(content, [done('b.1', NOON - DAY)], 0, NOON, { dailyMinutes: 4 })
    expect(plan.goal.main).toMatchObject({ kind: 'module', track: { id: 'b' } })
    expect(plan.nextLesson?.lesson.id).toBe('a.1')
    expect(goalAction(plan)).toMatchObject({ kind: 'lesson', href: '#/syllabus/b.2', name: 'Start lesson: B two' })
  })

  it('starts the listening drill on a listening day', () => {
    expect(goalAction(planToday(content, [], 3, NOON + DAY, { dailyMinutes: 6, listeningAnswersToday: 10 }))).toEqual({
      kind: 'listening',
      label: 'Start listening drill',
      name: 'Start listening drill',
      href: '#/speed/listening',
      note: '1 listening drill left, then 3 reviews.',
    })
  })

  it('falls back to the reviews when the main goal has no lesson left to open', () => {
    const plan = planToday(content, [], 2, NOON)
    const stuck: TodayPlan = { ...plan, goalLesson: null }
    expect(goalAction(stuck)).toMatchObject({ kind: 'reviews', note: '2 reviews due.' })
  })

  it('has no action once the goal is reached', () => {
    expect(goalAction(planToday(content, [done('a.1')], 0, NOON, { dailyMinutes: 4 }))).toBeNull()
  })
})
