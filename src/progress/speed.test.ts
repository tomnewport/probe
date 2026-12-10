import { describe, expect, it } from 'vitest'
import type { Attempt } from '../learner/repository'
import { exerciseTypeLabel, formatSeconds, median, speedWeek, weekStart } from './speed'

// Wednesday 2 December 2026, noon local time.
const NOW = new Date(2026, 11, 2, 12).getTime()
const at = (day: number, hour = 10) => new Date(2026, 11, day, hour).getTime()

let n = 0
const attempt = (fields: Partial<Attempt>): Attempt => ({
  id: `a${n++}`,
  updatedAt: 1,
  itemId: 'item',
  exerciseType: 'flashcard-de-en',
  correct: true,
  responseMs: 1000,
  at: NOW,
  ...fields,
})

describe('weekStart', () => {
  it('is local midnight on the Monday of the week', () => {
    expect(weekStart(NOW)).toEqual(new Date(2026, 10, 30))
  })
  it('treats Sunday as the end of the week, not the start', () => {
    expect(weekStart(new Date(2026, 11, 6, 23, 59).getTime())).toEqual(new Date(2026, 10, 30))
  })
  it('starts a new week at Monday midnight', () => {
    expect(weekStart(new Date(2026, 11, 7).getTime())).toEqual(new Date(2026, 11, 7))
  })
})

describe('median', () => {
  it('is the middle value of an odd-length list', () => {
    expect(median([5, 1, 3])).toBe(3)
  })
  it('is the mean of the two middle values of an even-length list', () => {
    expect(median([4, 1, 2, 10])).toBe(3)
  })
})

describe('speedWeek', () => {
  it('gives the median seconds per exercise type per day, Monday to Sunday', () => {
    const week = speedWeek(
      [
        // Monday 30 Nov: 1 s, 2 s, 6 s -> 2 s
        attempt({ at: new Date(2026, 10, 30, 9).getTime(), responseMs: 1000 }),
        attempt({ at: new Date(2026, 10, 30, 9).getTime(), responseMs: 6000 }),
        attempt({ at: new Date(2026, 10, 30, 9).getTime(), responseMs: 2000 }),
        // Wednesday 2 Dec: 1.5 s, 2.5 s -> 2 s
        attempt({ at: at(2, 8), responseMs: 1500 }),
        attempt({ at: at(2, 11), responseMs: 2500 }),
        // Sunday 6 Dec, a minute before midnight
        attempt({ at: new Date(2026, 11, 6, 23, 59).getTime(), responseMs: 1200 }),
        // Listening on Tuesday
        attempt({ exerciseType: 'listening', at: at(1), responseMs: 3000 }),
      ],
      NOW,
    )
    expect(week.dayStarts[0]).toBe(new Date(2026, 10, 30).getTime())
    expect(week.dayStarts[7]).toBe(new Date(2026, 11, 7).getTime())
    expect(week.series).toEqual([
      { exerciseType: 'flashcard-de-en', medianSeconds: [2, null, 2, null, null, null, 1.2] },
      { exerciseType: 'listening', medianSeconds: [null, 3, null, null, null, null, null] },
    ])
  })

  it('counts only correct answers', () => {
    const week = speedWeek(
      [attempt({ at: at(1), responseMs: 4000 }), attempt({ at: at(1), responseMs: 500, correct: false })],
      NOW,
    )
    expect(week.series[0].medianSeconds[1]).toBe(4)
  })

  it('leaves out attempts from other weeks', () => {
    const week = speedWeek(
      [
        attempt({ at: new Date(2026, 10, 29, 23, 59).getTime() }), // Sunday before
        attempt({ at: new Date(2026, 11, 7).getTime() }), // next Monday
      ],
      NOW,
    )
    expect(week.series).toEqual([])
  })

  it('leaves out Inspizient calls for someone else, whose time is only the wait', () => {
    const week = speedWeek(
      [
        attempt({ exerciseType: 'inspizient-call', responseMs: 800 }),
        attempt({ exerciseType: 'inspizient-call:other', responseMs: 3000 }),
      ],
      NOW,
    )
    expect(week.series.map((s) => s.exerciseType)).toEqual(['inspizient-call'])
  })

  it('ignores response times that are not valid durations', () => {
    const week = speedWeek([attempt({ at: at(1), responseMs: Number.NaN }), attempt({ at: at(1), responseMs: -5 })], NOW)
    expect(week.series).toEqual([])
  })
})

describe('exerciseTypeLabel', () => {
  it('names known exercise types', () => {
    expect(exerciseTypeLabel('flashcard-en-de')).toBe('Flashcards, English to German')
    expect(exerciseTypeLabel('first-exposure')).toBe('New words')
    expect(exerciseTypeLabel('find-the-place:bar')).toBe('Find the place, bar number')
    expect(exerciseTypeLabel('find-the-place:rehearsal')).toBe('Find the place, rehearsal mark')
    expect(exerciseTypeLabel('find-the-place:auftakt')).toBe('Find the place, Auftakt')
    expect(exerciseTypeLabel('find-the-place:word')).toBe('Find the place, word')
  })
  it('makes a readable name from other ids', () => {
    expect(exerciseTypeLabel('speed-drill')).toBe('Speed drill')
  })
})

describe('formatSeconds', () => {
  it('shows one decimal place', () => {
    expect(formatSeconds(2)).toBe('2.0 s')
    expect(formatSeconds(1.25)).toBe('1.3 s')
  })
})
