import type { ContentBundle } from '../content/schema'
import type { Progress } from '../learner/repository'
import { summariseSyllabus, type LessonSummary, type TrackSummary } from '../syllabus/summary'

/** The next Learn lesson: the first lesson in course order that isn't completed. */
export interface NextLesson {
  track: TrackSummary['track']
  lesson: LessonSummary['lesson']
  status: Exclude<LessonSummary['status'], 'completed'>
}

/**
 * Today's goal. Until rotating goals (#21) exist this is a fixed, effort-based
 * interim goal: one Learn lesson plus clearing the reviews that are due. The
 * Speed drill joins the goal once drills exist (#35).
 */
export interface TodayGoal {
  /** A lesson was completed today (local time). */
  lessonDone: boolean
  /** No reviews are due now. */
  reviewsCleared: boolean
  done: number
  total: number
}

export interface TodayPlan {
  /** Null when every lesson in the course is completed. */
  nextLesson: NextLesson | null
  /** Reviews due now. */
  reviewsDue: number
  goal: TodayGoal
}

/** Epoch ms of local midnight at the start of the day containing `now`. */
export function startOfDay(now: number): number {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** Epoch ms of local midnight at the end of the day containing `now`. */
export function endOfDay(now: number): number {
  const d = new Date(startOfDay(now))
  d.setDate(d.getDate() + 1)
  return d.getTime()
}

/**
 * Today's plan, from the content bundle, the learner's progress records and the
 * number of reviews due. `now` is epoch ms; nothing here reads the clock.
 */
export function planToday(
  content: Pick<ContentBundle, 'tracks' | 'lessons'>,
  progress: readonly Pick<Progress, 'id' | 'status' | 'completedAt'>[],
  reviewsDue: number,
  now: number,
): TodayPlan {
  const summary = summariseSyllabus(content, progress)
  let nextLesson: NextLesson | null = null
  search: for (const t of summary.tracks) {
    for (const { lesson, status } of t.lessons) {
      if (status !== 'completed') {
        nextLesson = { track: t.track, lesson, status }
        break search
      }
    }
  }

  const from = startOfDay(now)
  const to = endOfDay(now)
  const lessonDone = progress.some(
    (p) => p.status === 'completed' && p.completedAt !== undefined && p.completedAt >= from && p.completedAt < to,
  )
  const reviewsCleared = reviewsDue === 0
  const parts = [lessonDone, reviewsCleared]
  return {
    nextLesson,
    reviewsDue,
    goal: { lessonDone, reviewsCleared, done: parts.filter(Boolean).length, total: parts.length },
  }
}
