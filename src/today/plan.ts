import type { ContentBundle } from '../content/schema'
import type { Attempt, LearnerRepository, Progress } from '../learner/repository'
import { dueCount } from '../learner/scheduler'
import { MINIGAMES } from '../minigames/registry'
import { SPEED_DRILLS, type DrillContent } from '../speed/drills'
import { summariseSyllabus, type LessonSummary, type TrackSummary } from '../syllabus/summary'
import { DEFAULT_DAILY_MINUTES, completedBetween, readDailyMinutes } from './goals'
import { activeMinutes, emptyLog, planSession, readSessionLog, type Activity, type SessionLog, type SessionPlan } from './session'

/**
 * The next Learn lesson: the first playable lesson in course order that isn't completed,
 * skipping lesson types with no player (see `isPlayable`).
 */
export interface NextLesson {
  track: TrackSummary['track']
  lesson: LessonSummary['lesson']
  status: Exclude<LessonSummary['status'], 'completed'>
}

/** What the session is sized and measured from, beyond progress and reviews. */
export interface GoalInputs {
  /** The learner's daily practice time (default `DEFAULT_DAILY_MINUTES`). */
  dailyMinutes?: number
  /** Minutes practised today (see `activeMinutes`). */
  minutesToday?: number
  /** Today's session log (see `SessionLog`). */
  log?: SessionLog
  /** The Speed drills a Speed block rotates through. Default: none (lessons only). */
  drills?: readonly Activity[]
  /** The games a bonus is picked from. Default: none. */
  games?: readonly Activity[]
}

export interface TodayPlan {
  /** Null when every lesson in the course is completed. */
  nextLesson: NextLesson | null
  /** Reviews due now. */
  reviewsDue: number
  /** Today's session: minutes done, and the steps Continue plays next. */
  session: SessionPlan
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
 * Today's plan, from the content bundle, the learner's progress records, the number of
 * reviews due and the session inputs. `now` is epoch ms; nothing here reads the clock.
 */
export function planToday(
  content: Pick<ContentBundle, 'tracks' | 'lessons'>,
  progress: readonly Pick<Progress, 'id' | 'status' | 'completedAt'>[],
  reviewsDue: number,
  now: number,
  { dailyMinutes = DEFAULT_DAILY_MINUTES, minutesToday = 0, log = emptyLog(now), drills = [], games = [] }: GoalInputs = {},
): TodayPlan {
  const summary = summariseSyllabus(content, progress)
  const queue: { id: string; title: string; track: string }[] = []
  let nextLesson: NextLesson | null = null
  const seen = new Set<string>()
  for (const t of summary.tracks) {
    for (const { lesson, status, playable } of t.lessons) {
      // A lesson with no player could never be completed, so it would block the course: skip it.
      if (status === 'completed' || !playable || seen.has(lesson.id)) continue
      seen.add(lesson.id)
      nextLesson ??= { track: t.track, lesson, status }
      queue.push({ id: lesson.id, title: lesson.title, track: t.track.title })
    }
  }
  const lessonsToday = completedBetween(progress, startOfDay(now), endOfDay(now)).size
  const session = planSession({
    lessonQueue: queue,
    lessonsToday,
    reviewsDue,
    log,
    minutesDone: minutesToday,
    minutesTarget: dailyMinutes,
    drills,
    games,
    now,
  })
  return { nextLesson, reviewsDue, session }
}

/** The Speed drills the content can play, and every minigame, as the session rotates them. */
export function sessionActivities(content: Partial<DrillContent>): { drills: Activity[]; games: Activity[] } {
  const pick = ({ id, title }: Activity) => ({ id, title })
  return { drills: SPEED_DRILLS.filter((d) => d.available(content)).map(pick), games: MINIGAMES.map(pick) }
}

export type SessionRepository = Pick<LearnerRepository, 'listProgress' | 'listDueReviews' | 'listAttempts' | 'getSetting'>

/** Everything `planToday` needs, read from the learner's records. */
export async function loadTodayPlan(
  content: Pick<ContentBundle, 'tracks' | 'lessons'> & Partial<DrillContent>,
  repo: SessionRepository,
  now: number,
): Promise<TodayPlan & { attempts: Attempt[]; dailyMinutes: number; progress: Progress[]; log: SessionLog; lessonsToday: number }> {
  const [progress, due, attempts, dailyMinutes, log] = await Promise.all([
    repo.listProgress(),
    dueCount(repo, now),
    repo.listAttempts({ from: startOfDay(now), to: endOfDay(now) }),
    readDailyMinutes(repo),
    readSessionLog(repo, now),
  ])
  const plan = planToday(content, progress, due, now, {
    dailyMinutes,
    minutesToday: activeMinutes(attempts),
    log,
    ...sessionActivities(content),
  })
  const lessonsToday = completedBetween(progress, startOfDay(now), endOfDay(now)).size
  return { ...plan, attempts, dailyMinutes, progress, log, lessonsToday }
}
