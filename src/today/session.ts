import type { Attempt, LearnerRepository } from '../learner/repository'
import { drillHash, gameHash } from '../minigames/speed'
import { hashFor } from '../shell/routes'
import { REVIEW_SESSION_CAP } from '../reviews/session'
import { routeHash } from '../syllabus/syllabus'
import { dayNumber, LESSON_MINUTES, LISTENING_DRILL_MINUTES } from './goals'

/**
 * Today's session (Proposal A, "One button"). The day's goal is the learner's daily minutes,
 * and one Continue button plays the next step of a ready-made session:
 *
 * 1. **Warm-up:** the reviews due, before anything else.
 * 2. **Lesson** and **Speed** blocks, alternating: the next lesson in course order, then one
 *    Speed drill. The drill rotates (listening, Find the place, Inspizient calls…), so the
 *    variety comes from the drills, not from a goal that changes by the day.
 * 3. **Bonus:** once the minutes are done, today's character video, then one minigame. After
 *    them, Continue keeps offering lessons and drills for anyone who wants more.
 *
 * Reviews that come due again later return as a step after every few blocks.
 *
 * Nothing about the session's order is stored except a per-day count of the Speed blocks,
 * review sessions and bonus games finished and of visits to the videos (`SessionLog`), so the session resumes after a
 * reload or on the next visit, and starts afresh each day. Minutes are counted from the
 * learner's answers (see `activeMinutes`).
 */

export type StepKind = 'reviews' | 'lesson' | 'speed' | 'video' | 'bonus'

export interface SessionStep {
  kind: StepKind
  /** What the step is, e.g. the lesson's title or "Listening drill". */
  title: string
  /** A short line under the title, e.g. "Lesson · Probe". */
  detail: string
  /** Rough length, in whole minutes. */
  minutes: number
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
  /** Bonus games finished. */
  bonus: number
  /** Times the Videos screen (today's video) was opened. */
  video: number
}

export interface SessionPlan {
  /** Minutes practised today, from the learner's answers. */
  minutesDone: number
  /** The daily minutes setting. */
  minutesTarget: number
  /** The day's minutes are done. */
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
  minutesDone: number
  minutesTarget: number
  /** The Speed drills that can be played, in rotation order. */
  drills: readonly Activity[]
  /** The minigames a bonus is picked from. */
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
/** Rough minutes per bonus game. */
export const BONUS_MINUTES = 2
/** The route of today's video: the Videos screen, which shows it above the liked ones. */
export const VIDEO_HASH = '#/videos'
/** Rough seconds per review card, for the warm-up's length. */
const REVIEW_SECONDS = 20
/** A pause between answers longer than this doesn't count as practice. */
export const ACTIVE_GAP_MS = 60_000

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * Minutes practised, from answers: each answer counts the time since the one before, up to
 * `ACTIVE_GAP_MS`, so a break isn't counted; the first answer after a break counts its own
 * response time (also capped). Rounded down to whole minutes.
 */
export function activeMinutes(attempts: readonly Pick<Attempt, 'at' | 'responseMs'>[]): number {
  const times = [...attempts].sort((a, b) => a.at - b.at)
  let ms = 0
  for (let i = 0; i < times.length; i++) {
    const gap = i === 0 ? Infinity : times[i].at - times[i - 1].at
    ms += gap <= ACTIVE_GAP_MS ? gap : Math.min(Math.max(times[i].responseMs, 0), ACTIVE_GAP_MS)
  }
  return Math.floor(ms / 60_000)
}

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
  kind: Exclude<StepKind, 'lesson'>,
  now: number,
): Promise<void> {
  const log = await readSessionLog(repo, now)
  log[kind] += 1
  await repo.setSetting(SESSION_LOG_SETTING, JSON.stringify(log))
}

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
  const { lessonQueue, drills, games, minutesTarget, now, count = STEPS_AHEAD } = inputs
  let { lessonsToday: lessons, reviewsDue: due, minutesDone: minutes } = inputs
  let { speed, reviews, bonus, video } = inputs.log
  let queue = 0
  const steps: SessionStep[] = []
  const gameSeed = dayNumber(now)

  while (steps.length < count) {
    if (due > 0 && reviews < 1 + Math.floor((lessons + speed) / REVIEW_EVERY)) {
      const cards = Math.min(due, REVIEW_SESSION_CAP)
      const m = Math.max(1, Math.round((cards * REVIEW_SECONDS) / 60))
      steps.push({ kind: 'reviews', title: 'Reviews', detail: `Warm-up · ${plural(cards, 'card', 'cards')}`, minutes: m, href: hashFor('reviews') })
      reviews++
      due = 0
      minutes += m
    } else if (minutes >= minutesTarget && video === 0 && inputs.video !== false) {
      steps.push({ kind: 'video', title: 'Today’s video', detail: 'Bonus video', minutes: 1, href: VIDEO_HASH })
      video++
      minutes += 1
    } else if (minutes >= minutesTarget && bonus === 0 && games.length > 0) {
      const game = games[gameSeed % games.length]
      steps.push({ kind: 'bonus', title: game.title, detail: 'Bonus game', minutes: BONUS_MINUTES, href: gameHash(game.id) })
      bonus++
      minutes += BONUS_MINUTES
    } else if ((lessons <= speed || drills.length === 0) && queue < lessonQueue.length) {
      const lesson = lessonQueue[queue++]
      steps.push({ kind: 'lesson', title: lesson.title, detail: `Lesson · ${lesson.track}`, minutes: LESSON_MINUTES, href: routeHash(lesson.id) })
      lessons++
      minutes += LESSON_MINUTES
    } else if (drills.length > 0) {
      const drill = drills[speed % drills.length]
      steps.push({ kind: 'speed', title: drill.title, detail: 'Speed drill', minutes: LISTENING_DRILL_MINUTES, href: drillHash(drill.id) })
      speed++
      minutes += LISTENING_DRILL_MINUTES
    } else break
  }

  return {
    minutesDone: inputs.minutesDone,
    minutesTarget,
    reached: inputs.minutesDone >= minutesTarget,
    steps,
  }
}

/** The four parts of a day's session, as the bar at the top of a session screen shows them. */
export type SegmentKind = 'warm-up' | 'lesson' | 'speed' | 'bonus'
export interface Segment {
  kind: SegmentKind
  label: string
  state: 'done' | 'now' | 'todo'
}

const SEGMENT_LABELS: Record<SegmentKind, string> = { 'warm-up': 'Warm-up', lesson: 'Lesson', speed: 'Speed', bonus: 'Bonus' }

/**
 * Where the learner is in today's session: the warm-up is done once a review session ends (or
 * when nothing was due), the lesson once a lesson is completed today, Speed once a drill is
 * finished and the bonus once a game is played or the video watched. `current` is the part on
 * screen now.
 */
export function sessionSegments(
  { log, lessonsToday, reviewsDue }: { log: SessionLog; lessonsToday: number; reviewsDue: number },
  current: SegmentKind | null,
): Segment[] {
  const done: Record<SegmentKind, boolean> = {
    'warm-up': log.reviews > 0 || reviewsDue === 0,
    lesson: lessonsToday > 0,
    speed: log.speed > 0,
    bonus: log.bonus > 0 || log.video > 0,
  }
  return (Object.keys(SEGMENT_LABELS) as SegmentKind[]).map((kind) => ({
    kind,
    label: SEGMENT_LABELS[kind],
    state: kind === current ? 'now' : done[kind] ? 'done' : 'todo',
  }))
}
