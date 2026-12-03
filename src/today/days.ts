import type { ContentBundle, Lesson } from '../content/schema'
import type { Attempt, Progress } from '../learner/repository'
import { summariseSyllabus } from '../syllabus/summary'
import {
  LISTENING_DRILL_ANSWERS,
  completedBefore,
  completedBetween,
  goalForDay,
  listeningAnswers,
  type DailyGoal,
} from './goals'
import { startOfDay, type TodayGoal } from './plan'

/**
 * The 5-day plan (#84). Tom's model: each day is "a plan for a day on which learning could
 * happen, or a retro on a day on which learning did happen. Skip a day or fall behind - no
 * issue, it re-plans as it goes. We can look at the next 5 days - no point looking beyond that."
 *
 * - **Plans:** today and the four days after it, and no further. Each day's goal is the
 *   rotating goal (#21) for that date, sized to the daily minutes. Lessons are planned in
 *   course order, assuming the days before are done as planned.
 * - **Re-planning:** nothing is stored. The plan is worked out afresh from what has actually
 *   been done every time it is shown, so a skipped day or an unfinished goal simply moves the
 *   lessons it had on to the next days. Nothing is marked missed or overdue.
 * - **Retros:** each of the last `RETRO_DAYS` days on which the learner practised (completed a
 *   lesson or answered anything) shows what they did. Days without practice aren't shown.
 */

/** Days planned: today and the next four. */
export const PLAN_DAYS = 5
/** Past days looked back over for retros. */
export const RETRO_DAYS = 5

export type LessonRef = Pick<Lesson, 'id' | 'title'>

/** What was done on a day. */
export interface DayRetro {
  /** Lessons completed that day, in course order. */
  lessons: LessonRef[]
  /** Whole listening drills done (`LISTENING_DRILL_ANSWERS` answers each). */
  listeningDrills: number
  /** Every answer given that day, in lessons, reviews and drills. */
  answers: number
}

export interface PlannedDay {
  kind: 'plan'
  /** Epoch ms of the day's local midnight. */
  day: number
  /** 0 for today, 1 for tomorrow, and so on. */
  offset: number
  goal: DailyGoal
  /** Units of the goal still to do (all of it, for a day after today). */
  toDo: number
  /** The lessons planned for what is still to do, in course order (lessons and module goals). */
  lessons: LessonRef[]
  /** What has been done so far, for today; undefined for later days or when nothing is done yet. */
  done?: DayRetro
}

export interface RetroDay {
  kind: 'retro'
  day: number
  /** Negative: -1 for yesterday. */
  offset: number
  done: DayRetro
}

export type DayEntry = RetroDay | PlannedDay

/** Local midnight `n` days after the day containing `at` (DST-safe). */
export function addDays(at: number, n: number): number {
  const d = new Date(startOfDay(at))
  d.setDate(d.getDate() + n)
  return d.getTime()
}

type Content = Pick<ContentBundle, 'tracks' | 'lessons'>
type ProgressRecord = Pick<Progress, 'id' | 'status' | 'completedAt'>

/** Lessons in course order, each once, skipping lesson types with no player (see `isPlayable`), as Today's Learn card does. */
function playableInOrder(content: Content): LessonRef[] {
  const seen = new Set<string>()
  const out: LessonRef[] = []
  for (const t of summariseSyllabus(content, []).tracks) {
    for (const { lesson, playable } of t.lessons) {
      if (seen.has(lesson.id) || !playable) continue
      seen.add(lesson.id)
      out.push({ id: lesson.id, title: lesson.title })
    }
  }
  return out
}

/** The lessons a goal plans: the next `count` lessons not in `done`, or the goal's module's. */
function lessonsFor(goal: DailyGoal, count: number, content: Content, order: LessonRef[], done: ReadonlySet<string>): LessonRef[] {
  if (goal.kind === 'listening' || count <= 0) return []
  const todo = order.filter((l) => !done.has(l.id))
  if (goal.kind === 'lessons') return todo.slice(0, count)
  const track = content.tracks.find((t) => t.id === goal.track?.id)
  const inTrack = new Set(track?.lessonIds ?? [])
  return todo.filter((l) => inTrack.has(l.id))
}

function retroFor(content: Content, completed: ReadonlySet<string>, attempts: readonly Pick<Attempt, 'exerciseType'>[], order: LessonRef[]): DayRetro {
  const titles = new Map(content.lessons.map((l) => [l.id, l.title]))
  // Course order first, then anything else completed (e.g. a lesson with no player).
  const lessons = order.filter((l) => completed.has(l.id))
  for (const id of completed) {
    if (!lessons.some((l) => l.id === id)) lessons.push({ id, title: titles.get(id) ?? id })
  }
  return {
    lessons,
    listeningDrills: Math.floor(listeningAnswers(attempts) / LISTENING_DRILL_ANSWERS),
    answers: attempts.length,
  }
}

const practised = (r: DayRetro) => r.lessons.length > 0 || r.answers > 0

/**
 * The days around today, oldest first: retros for the last `RETRO_DAYS` days with practice,
 * then plans for today and the next `PLAN_DAYS - 1` days.
 *
 * `today` is today's goal as `planToday` works it out, so the plan's first day agrees with
 * the goal card. `attempts` should cover at least the retro days and today (others are
 * ignored). `now` is epoch ms; nothing here reads the clock.
 */
export function planDays(
  content: Content,
  progress: readonly ProgressRecord[],
  attempts: readonly Pick<Attempt, 'exerciseType' | 'at'>[],
  today: Pick<TodayGoal, 'main' | 'mainDone'>,
  dailyMinutes: number,
  now: number,
): DayEntry[] {
  const order = playableInOrder(content)
  const lessonIds = new Set(content.lessons.map((l) => l.id))
  const dayRetro = (from: number) => {
    const to = addDays(from, 1)
    const completed = new Set([...completedBetween(progress, from, to)].filter((id) => lessonIds.has(id)))
    return retroFor(content, completed, attempts.filter((a) => a.at >= from && a.at < to), order)
  }

  const entries: DayEntry[] = []
  for (let offset = -RETRO_DAYS; offset < 0; offset++) {
    const day = addDays(now, offset)
    const done = dayRetro(day)
    if (practised(done)) entries.push({ kind: 'retro', day, offset, done })
  }

  // Today: the goal as it stands, with what's left of it planned.
  const todayStart = startOfDay(now)
  const doneToday = dayRetro(todayStart)
  // What's done by the end of today if today's plan is kept; each later day builds on the one before.
  const projected = completedBefore(progress, addDays(now, 1))
  const toDo = Math.max(0, today.main.target - today.mainDone)
  const todayLessons = lessonsFor(today.main, toDo, content, order, projected)
  entries.push({
    kind: 'plan',
    day: todayStart,
    offset: 0,
    goal: today.main,
    toDo,
    lessons: todayLessons,
    ...(practised(doneToday) ? { done: doneToday } : {}),
  })
  keep(today.main, toDo, todayLessons, content, projected)

  for (let offset = 1; offset < PLAN_DAYS; offset++) {
    const day = addDays(now, offset)
    const goal = goalForDay(content, projected, dailyMinutes, day)
    const lessons = lessonsFor(goal, goal.target, content, order, projected)
    entries.push({ kind: 'plan', day, offset, goal, toDo: goal.target, lessons })
    keep(goal, goal.target, lessons, content, projected)
  }
  return entries
}

/** Adds what a day's plan completes to `projected`, as if the day goes to plan. */
function keep(goal: DailyGoal, toDo: number, lessons: LessonRef[], content: Content, projected: Set<string>) {
  for (const l of lessons) projected.add(l.id)
  // A module goal finishes the whole track, including lessons with no player yet.
  if (goal.kind === 'module' && toDo > 0) {
    for (const id of content.tracks.find((t) => t.id === goal.track?.id)?.lessonIds ?? []) projected.add(id)
  }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "A, B, C and 2 more": at most `max` titles. */
export function titleList(lessons: readonly LessonRef[], max = 3): string {
  const titles = lessons.slice(0, max).map((l) => l.title)
  const more = lessons.length - titles.length
  return more > 0 ? `${titles.join(', ')} and ${more} more` : titles.join(', ')
}

/** The day's name: Yesterday, Today, Tomorrow, or e.g. "Saturday 5 Dec". */
export function dayLabel(entry: Pick<DayEntry, 'day' | 'offset'>): string {
  if (entry.offset === 0) return 'Today'
  if (entry.offset === 1) return 'Tomorrow'
  if (entry.offset === -1) return 'Yesterday'
  return new Date(entry.day).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })
}

/**
 * A planned day's plan, e.g. "7 lessons: At the stage door, Signing in, … and 4 more",
 * "10 listening drills" or "Finish Ankommen: …". For today it counts what is left.
 */
export function planText(entry: PlannedDay): string {
  const { goal, toDo, lessons, offset } = entry
  if (toDo === 0) return 'Nothing left on the plan'
  // Today, once some of the goal is done: "2 more lessons".
  const more = offset === 0 && toDo < goal.target ? 'more ' : ''
  const head =
    goal.kind === 'listening'
      ? plural(toDo, `${more}listening drill`, `${more}listening drills`)
      : goal.kind === 'module'
        ? `Finish ${goal.track?.title ?? 'this module'}`
        : plural(toDo, `${more}lesson`, `${more}lessons`)
  return lessons.length > 0 ? `${head}: ${titleList(lessons)}` : head
}

/** What was done, e.g. "Completed At the stage door · 1 listening drill · 42 answers". */
export function retroText(done: DayRetro): string {
  const parts: string[] = []
  if (done.lessons.length > 0) parts.push(`Completed ${titleList(done.lessons)}`)
  if (done.listeningDrills > 0) parts.push(plural(done.listeningDrills, 'listening drill', 'listening drills'))
  if (done.answers > 0) parts.push(plural(done.answers, 'answer', 'answers'))
  return parts.join(' · ')
}
