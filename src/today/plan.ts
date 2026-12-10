import type { ContentBundle } from '../content/schema'
import type { Progress } from '../learner/repository'
import {
  DEFAULT_DAILY_MINUTES,
  completedBefore,
  completedBetween,
  goalDone,
  goalForDay,
  type DailyGoal,
} from './goals'
import { summariseSyllabus, type LessonSummary, type TrackSummary } from '../syllabus/summary'

/**
 * The next Learn lesson: the first playable lesson in course order that isn't completed,
 * skipping lesson types with no player (see `isPlayable`).
 */
export interface NextLesson {
  track: TrackSummary['track']
  lesson: LessonSummary['lesson']
  status: Exclude<LessonSummary['status'], 'completed'>
}

/**
 * Today's goal: the day's rotating main goal (see `./goals.ts`) plus clearing
 * the reviews that are due. `done` and `total` count units: the main goal's
 * lessons or drills, plus one for the reviews.
 */
export interface TodayGoal {
  main: DailyGoal
  /** Units of the main goal done today, at most `main.target`. */
  mainDone: number
  /** No reviews are due now. */
  reviewsCleared: boolean
  done: number
  total: number
  /** Tomorrow's main goal (the alternative kind), as things stand now. */
  tomorrow: DailyGoal
}

/** What the goal is sized and measured from, beyond progress and reviews. */
export interface GoalInputs {
  /** The learner's daily practice time (default `DEFAULT_DAILY_MINUTES`). */
  dailyMinutes?: number
  /** Listening-drill answers given today (local time). */
  listeningAnswersToday?: number
}

export interface TodayPlan {
  /** Null when every lesson in the course is completed. */
  nextLesson: NextLesson | null
  /**
   * The lesson that counts towards today's main goal: for a module goal, the next
   * playable lesson in that track; otherwise `nextLesson`. Null when there is none.
   */
  goalLesson: NextLesson | null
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
 * Today's plan, from the content bundle, the learner's progress records, the
 * number of reviews due and the goal inputs. `now` is epoch ms; nothing here
 * reads the clock.
 */
export function planToday(
  content: Pick<ContentBundle, 'tracks' | 'lessons'>,
  progress: readonly Pick<Progress, 'id' | 'status' | 'completedAt'>[],
  reviewsDue: number,
  now: number,
  { dailyMinutes = DEFAULT_DAILY_MINUTES, listeningAnswersToday = 0 }: GoalInputs = {},
): TodayPlan {
  const summary = summariseSyllabus(content, progress)
  const firstOpen = (tracks: readonly TrackSummary[]): NextLesson | null => {
    for (const t of tracks) {
      for (const { lesson, status, playable } of t.lessons) {
        // A lesson with no player could never be completed, so it would block the course: skip it.
        if (status !== 'completed' && playable) return { track: t.track, lesson, status }
      }
    }
    return null
  }
  const nextLesson = firstOpen(summary.tracks)

  const from = startOfDay(now)
  const to = endOfDay(now)
  const main = goalForDay(content, completedBefore(progress, from), dailyMinutes, now)
  const mainDone = goalDone(main, content, completedBetween(progress, from, to), listeningAnswersToday)
  const tomorrow = goalForDay(content, completedBefore(progress, to), dailyMinutes, to)
  const reviewsCleared = reviewsDue === 0
  const goalLesson =
    main.kind === 'module' ? firstOpen(summary.tracks.filter((t) => t.track.id === main.track?.id)) : nextLesson
  return {
    nextLesson,
    goalLesson,
    reviewsDue,
    goal: {
      main,
      mainDone,
      reviewsCleared,
      done: mainDone + (reviewsCleared ? 1 : 0),
      total: main.target + 1,
      tomorrow,
    },
  }
}
