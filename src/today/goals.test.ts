import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DAILY_MINUTES,
  completedBefore,
  completedBetween,
  dailyMinutesFrom,
  dayNumber,
  listeningAnswers,
  readDailyMinutes,
} from './goals'

const DAY = 24 * 3600 * 1000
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
})

describe('helpers', () => {
  it('numbers local calendar days', () => {
    const noon = new Date(2026, 11, 1, 12).getTime()
    expect(dayNumber(noon + DAY) - dayNumber(noon)).toBe(1)
    expect(dayNumber(new Date(2026, 11, 1, 0, 1).getTime())).toBe(dayNumber(new Date(2026, 11, 1, 23, 59).getTime()))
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
