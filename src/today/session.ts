import type { LearnerRepository } from '../learner/repository'
import { drillHash, gameHash } from '../minigames/speed'
import { hashFor } from '../shell/routes'
import { REVIEW_SESSION_CAP } from '../reviews/session'
import { routeHash } from '../syllabus/syllabus'
import { dayNumber, LESSON_MINUTES, LISTENING_DRILL_MINUTES } from './goals'

/**
 * Today's session (Proposal A, "One button"). The day's goal is a number of activities (lessons,
 * Speed drills and a warm-up of reviews), sized from the learner's daily minutes, and one
 * Continue button plays the next step of a ready-made session:
 *
 * 1. **Warm-up:** the reviews due, before anything else.
 * 2. **Lesson** and **Speed** blocks, alternating: the next lesson in course order, then one
 *    Speed drill. The drill rotates (listening, Find the place, Inspizient calls…), so the
 *    variety comes from the drills, not from a goal that changes by the day. Every other day is a
 *    **game day** (#226): a minigame takes the first Speed slot, and finishing its round fills it.
 * 3. **Bonus:** once the day's activities are done, today's character video, then one minigame. After
 *    them, Continue keeps offering lessons and drills for anyone who wants more.
 *
 * Reviews that come due again later return as a step after every few blocks.
 *
 * Nothing about the session's order is stored except a per-day count of the Speed blocks,
 * review sessions and bonus games finished and of visits to the videos (`SessionLog`), so the session resumes after a
 * reload or on the next visit, and starts afresh each day.
 */

export type StepKind = 'reviews' | 'lesson' | 'speed' | 'game' | 'video' | 'bonus'

export interface SessionStep {
  kind: StepKind
  /** What the step is, e.g. the lesson's title or "Listening drill". */
  title: string
  /** A short line under the title, e.g. "Lesson · Probe". */
  detail: string
  /** The route that plays the step. */
  href: string
}

/** Per-day counts of the session steps that leave no other trace the session can read. */
export interface SessionLog {
  /** `dayNumber` of the day the counts are for. */
  day: number
  /** Speed drills finished. */
  speed: number
  /** Review sessions finished. */
  reviews: number
  /** Game rounds finished: the day's planned game and bonus games. */
  bonus: number
  /** Times the Videos screen (today's video) was opened. */
  video: number
}

export interface SessionPlan {
  /** Activities done today: lessons completed, Speed drills and review sessions finished. */
  done: number
  /** The day's activities: its lessons and Speed drills (see `sessionSplit`), and a warm-up if reviews were due. */
  target: number
  /** The day's activities are done. */
  reached: boolean
  /** The next steps, first one first: Continue plays `steps[0]`. Empty only if nothing is playable. */
  steps: SessionStep[]
}

export interface Activity {
  id: string
  title: string
}

export interface SessionInputs {
  /** Lessons still to do, in course order (playable only). */
  lessonQueue: readonly { id: string; title: string; track: string }[]
  /** Lessons completed today. */
  lessonsToday: number
  reviewsDue: number
  log: SessionLog
  /** The daily minutes setting, which sizes the day (see `sessionSplit`). */
  dailyMinutes: number
  /** The Speed drills that can be played, in rotation order. */
  drills: readonly Activity[]
  /** The minigames the game days and the bonus rotate through. */
  games: readonly Activity[]
  /** Whether to offer today's video as a bonus (default true). */
  video?: boolean
  /** Epoch ms, to rotate the bonus game by the date. */
  now: number
  /** How many steps to plan. */
  count?: number
}

/** Setting key of the `SessionLog`. */
export const SESSION_LOG_SETTING = 'sessionLog'
/** Steps shown ahead on Today. */
export const STEPS_AHEAD = 3
/** A review session comes back (if reviews are due) after this many lesson and Speed blocks. */
export const REVIEW_EVERY = 4
/** The route of today's video: the Videos screen, which shows it above the liked ones. */
export const VIDEO_HASH = '#/videos'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** An empty log for the day containing `now`. */
export const emptyLog = (now: number): SessionLog => ({ day: dayNumber(now), speed: 0, reviews: 0, bonus: 0, video: 0 })

/** The stored log, if it is today's; otherwise an empty one. A malformed value counts as empty. */
export function parseLog(value: unknown, now: number): SessionLog {
  const empty = emptyLog(now)
  if (typeof value !== 'string') return empty
  try {
    const log = JSON.parse(value) as Partial<SessionLog>
    if (log.day !== empty.day) return empty
    const n = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x >= 0 ? x : 0)
    return { day: empty.day, speed: n(log.speed), reviews: n(log.reviews), bonus: n(log.bonus), video: n(log.video) }
  } catch {
    return empty
  }
}

export async function readSessionLog(repo: Pick<LearnerRepository, 'getSetting'>, now: number): Promise<SessionLog> {
  return parseLog(await repo.getSetting(SESSION_LOG_SETTING), now)
}

/** Counts a finished Speed drill, review session or bonus game, or a visit to the videos, towards today's session. */
export async function logSessionStep(
  repo: Pick<LearnerRepository, 'getSetting' | 'setSetting'>,
  kind: keyof Omit<SessionLog, 'day'>,
  now: number,
): Promise<void> {
  const log = await readSessionLog(repo, now)
  log[kind] += 1
  await repo.setSetting(SESSION_LOG_SETTING, JSON.stringify(log))
}

/** Whether a minigame takes one of the day's Speed slots: every other day (#226). */
export const isGameDay = (day: number): boolean => day % 2 === 0

/** The day's Speed steps done: its drills, and on a game day the game. */
export const speedStepsDone = (log: SessionLog, now: number): number => log.speed + (isGameDay(dayNumber(now)) && log.bonus > 0 ? 1 : 0)

/** Lessons and Speed drills a day of `minutes` holds, in pairs (at least one of each). */
export function sessionSplit(minutes: number): { lessons: number; drills: number } {
  const pairs = Math.max(1, Math.floor(minutes / (LESSON_MINUTES + LISTENING_DRILL_MINUTES)))
  return { lessons: pairs, drills: pairs }
}

/**
 * The session's next steps. Pure: everything comes from `inputs`. Each step is planned as if
 * the ones before it are done, so the list reads as "this, then this, then this".
 */
export function planSession(inputs: SessionInputs): SessionPlan {
  const { lessonQueue, drills, games, now, count = STEPS_AHEAD } = inputs
  let { lessonsToday: lessons, reviewsDue: due } = inputs
  let { speed, reviews, bonus, video } = inputs.log
  const split = sessionSplit(inputs.dailyMinutes)
  const target = split.lessons + split.drills + (inputs.reviewsDue > 0 || reviews > 0 ? 1 : 0)
  const day = dayNumber(now)
  // The day's game, if it has one. Any finished round fills its slot, once.
  const planned = isGameDay(day) && games.length > 0 ? Math.floor(day / 2) % games.length : undefined
  const slotFilled = () => (planned !== undefined && bonus > 0 ? 1 : 0)
  /** Speed slots done: drills, and the day's game. */
  const slots = () => speed + slotFilled()
  // Rounds after the planned one are the bonus.
  const bonusDone = () => bonus - slotFilled() > 0
  const doneToday = lessons + slots() + reviews
  let done = doneToday
  let queue = 0
  const steps: SessionStep[] = []

  while (steps.length < count) {
    if (due > 0 && reviews < 1 + Math.floor((lessons + slots()) / REVIEW_EVERY)) {
      const cards = Math.min(due, REVIEW_SESSION_CAP)
      steps.push({ kind: 'reviews', title: 'Reviews', detail: `Warm-up · ${plural(cards, 'card', 'cards')}`, href: hashFor('reviews') })
      reviews++
      due = 0
      done++
    } else if (done >= target && video === 0 && inputs.video !== false) {
      steps.push({ kind: 'video', title: 'Today’s video', detail: 'Bonus video', href: VIDEO_HASH })
      video++
    } else if (done >= target && !bonusDone() && games.length > 0) {
      const game = games[(planned === undefined ? day : planned + 1) % games.length]
      steps.push({ kind: 'bonus', title: game.title, detail: 'Bonus game', href: gameHash(game.id) })
      bonus++
    } else if ((lessons <= slots() || (drills.length === 0 && (planned === undefined || bonus > 0))) && queue < lessonQueue.length) {
      const lesson = lessonQueue[queue++]
      steps.push({ kind: 'lesson', title: lesson.title, detail: `Lesson · ${lesson.track}`, href: routeHash(lesson.id) })
      lessons++
      done++
    } else if (planned !== undefined && bonus === 0) {
      const game = games[planned]
      steps.push({ kind: 'game', title: game.title, detail: 'Speed game', href: gameHash(game.id) })
      bonus++
      done++
    } else if (drills.length > 0) {
      const drill = drills[speed % drills.length]
      steps.push({ kind: 'speed', title: drill.title, detail: 'Speed drill', href: drillHash(drill.id) })
      speed++
      done++
    } else break
  }

  return { done: doneToday, target, reached: doneToday >= target, steps }
}
