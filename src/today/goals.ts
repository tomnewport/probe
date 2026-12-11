import type { Attempt, LearnerRepository, Progress, SettingValue } from '../learner/repository'

/**
 * Daily practice time and what the day's work is measured from. The day's goal is the
 * learner's daily minutes, played as a session (see `./session.ts`).
 */

/** Setting key for the learner's daily practice time, in minutes. */
export const DAILY_MINUTES_SETTING = 'dailyMinutes'
/** Daily minutes when none are set: the low end of the 30–60 min/day target (#4). */
export const DEFAULT_DAILY_MINUTES = 30
/** Choices offered in Settings. */
export const DAILY_MINUTES_OPTIONS = [15, 30, 45, 60] as const
/** Minutes per Learn lesson: lessons are 3–5 minutes (#4). */
export const LESSON_MINUTES = 4
/** Minutes per listening drill, including feedback. */
export const LISTENING_DRILL_MINUTES = 3
/** Listening answers that make up one drill. */
export const LISTENING_DRILL_ANSWERS = 10
/** `exerciseType` of listening-drill attempts. */
export const LISTENING_EXERCISE = 'listening'

const MIN_MINUTES = 5
const MAX_MINUTES = 240

/** A stored daily-minutes setting, or the default if it is missing or out of range. */
export function dailyMinutesFrom(value: SettingValue | undefined): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= MIN_MINUTES && value <= MAX_MINUTES
    ? value
    : DEFAULT_DAILY_MINUTES
}

export async function readDailyMinutes(repo: Pick<LearnerRepository, 'getSetting'>): Promise<number> {
  return dailyMinutesFrom(await repo.getSetting(DAILY_MINUTES_SETTING))
}

/** Whole local calendar days since 1 Jan 1970, for the day containing `now`. Unaffected by DST. */
export function dayNumber(now: number): number {
  const d = new Date(now)
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000)
}

/** Listening-drill answers among `attempts`. */
export const listeningAnswers = (attempts: readonly Pick<Attempt, 'exerciseType'>[]) =>
  attempts.filter((a) => a.exerciseType === LISTENING_EXERCISE).length

/** Lesson ids completed in `[from, to)` (local time). */
export function completedBetween(
  progress: readonly Pick<Progress, 'id' | 'status' | 'completedAt'>[],
  from: number,
  to: number,
): Set<string> {
  return new Set(
    progress
      .filter((p) => p.status === 'completed' && p.completedAt !== undefined && p.completedAt >= from && p.completedAt < to)
      .map((p) => p.id),
  )
}

/** Lesson ids completed before `to`. A completed record without a time counts as completed before. */
export function completedBefore(
  progress: readonly Pick<Progress, 'id' | 'status' | 'completedAt'>[],
  to: number,
): Set<string> {
  return new Set(
    progress.filter((p) => p.status === 'completed' && (p.completedAt === undefined || p.completedAt < to)).map((p) => p.id),
  )
}
