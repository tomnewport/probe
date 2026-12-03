import type { ContentBundle, Track } from '../content/schema'
import { isPlayable } from '../learn/playable'
import type { Attempt, LearnerRepository, Progress, SettingValue } from '../learner/repository'

/**
 * Rotating daily goals (#21). Each day has one main goal, sized to the learner's
 * daily minutes:
 *
 * - `lessons`: complete a number of Learn lessons;
 * - `listening`: do a number of listening drills;
 * - `module`: finish a track, offered instead of a lessons day when the track's
 *   remaining lessons fit in the day's minutes and fill at least half of them.
 *
 * A lessons goal never asks for more lessons than the course has left that can be
 * played, and a module goal counts only a track's playable lessons (see `isPlayable`).
 *
 * Days alternate between lessons and listening (by local calendar date), so the
 * goal changes from one day to the next and tomorrow's is always the
 * alternative. Clearing the reviews due stays part of every day's goal (see
 * `planToday`).
 */
export type GoalKind = 'lessons' | 'listening' | 'module'

export interface DailyGoal {
  kind: GoalKind
  /** Units to complete: lessons, listening drills, or the track's lessons left at the start of the day. */
  target: number
  /** The track to finish, for a `module` goal. */
  track?: Pick<Track, 'id' | 'title'>
}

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

/** Lessons that fit in the day's minutes (at least one). */
export const lessonBudget = (minutes: number) => Math.max(1, Math.floor(minutes / LESSON_MINUTES))
/** Listening drills that fit in the day's minutes (at least one). */
export const drillBudget = (minutes: number) => Math.max(1, Math.floor(minutes / LISTENING_DRILL_MINUTES))

/** Whole local calendar days since 1 Jan 1970, for the day containing `now`. Unaffected by DST. */
export function dayNumber(now: number): number {
  const d = new Date(now)
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000)
}

/**
 * The main goal for the day containing `now`. `completedBefore` is the set of
 * lesson ids completed before that day starts, so the goal doesn't change while
 * the learner works through it.
 */
export function goalForDay(
  content: Pick<ContentBundle, 'tracks' | 'lessons'>,
  completedBefore: ReadonlySet<string>,
  minutes: number,
  now: number,
): DailyGoal {
  // Only lessons with a player can be completed, so only they count towards a goal.
  const lessonIds = new Set(content.lessons.filter(isPlayable).map((l) => l.id))
  const inCourse = (track: Track) => new Set(track.lessonIds.filter((id) => lessonIds.has(id)))
  const remaining = (track: Track) => [...inCourse(track)].filter((id) => !completedBefore.has(id)).length
  const totalLeft = new Set(content.tracks.flatMap((t) => [...inCourse(t)].filter((id) => !completedBefore.has(id)))).size
  const listeningDay = dayNumber(now) % 2 === 1

  if (listeningDay || totalLeft === 0) return { kind: 'listening', target: drillBudget(minutes) }

  // Never ask for more lessons than the course has left to play.
  const budget = Math.min(lessonBudget(minutes), totalLeft)
  for (const track of content.tracks) {
    const left = remaining(track)
    // Only a started track: finishing one you haven't begun isn't "close".
    const started = left < inCourse(track).size
    // Sized to the day: at least half the day's lessons, unless it is all the course has left.
    const sized = left >= Math.ceil(budget / 2)
    if (left > 0 && left <= budget && started && sized) {
      return { kind: 'module', target: left, track: { id: track.id, title: track.title } }
    }
  }
  return { kind: 'lessons', target: budget }
}

/** Units of `goal` done today: lessons completed, listening drills done, or the track's lessons completed. */
export function goalDone(
  goal: DailyGoal,
  content: Pick<ContentBundle, 'tracks'>,
  completedToday: ReadonlySet<string>,
  listeningAnswersToday: number,
): number {
  let n: number
  if (goal.kind === 'listening') n = Math.floor(listeningAnswersToday / LISTENING_DRILL_ANSWERS)
  else if (goal.kind === 'lessons') n = completedToday.size
  else {
    const track = content.tracks.find((t) => t.id === goal.track?.id)
    n = track ? new Set(track.lessonIds.filter((id) => completedToday.has(id))).size : 0
  }
  return Math.min(n, goal.target)
}

/** Listening-drill answers among `attempts`. */
export const listeningAnswers = (attempts: readonly Pick<Attempt, 'exerciseType'>[]) =>
  attempts.filter((a) => a.exerciseType === LISTENING_EXERCISE).length

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** The goal as an instruction, e.g. "Learn 7 lessons". */
export function goalLabel(goal: DailyGoal): string {
  switch (goal.kind) {
    case 'lessons':
      return `Learn ${plural(goal.target, 'lesson', 'lessons')}`
    case 'listening':
      return `Do ${plural(goal.target, 'listening drill', 'listening drills')}`
    case 'module':
      return `Finish ${goal.track?.title ?? 'this module'}`
  }
}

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
