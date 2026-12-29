import type { Attempt } from '../learner/repository'

/** Short day names for the chart, Monday first. */
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
/** Full day names, for the table and accessible labels. */
export const DAY_NAMES_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const

/** One exercise type's median response time on each day of the week. */
export interface SpeedSeries {
  exerciseType: string
  /** Median seconds per day, Monday first; null on days with no correct answers. */
  medianSeconds: (number | null)[]
}

export interface SpeedWeek {
  /** Epoch ms of local midnight starting each day, Monday first; the eighth entry ends Sunday. */
  dayStarts: number[]
  /** One series per exercise type answered correctly this week, sorted by type. */
  series: SpeedSeries[]
}

/** Local midnight on the Monday of the week containing `at`. */
export function weekStart(at: number): Date {
  const d = new Date(at)
  const sinceMonday = (d.getDay() + 6) % 7
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - sinceMonday)
}

/** The median of a non-empty list of numbers. */
export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/**
 * The speed metric for the week (Monday to Sunday, local time) containing `now`:
 * the median response time in seconds per exercise type per day.
 *
 * Only correct answers count: a wrong answer or "I don't know" can be quick
 * without showing the learner knows the answer.
 */
export function speedWeek(attempts: readonly Attempt[], now: number): SpeedWeek {
  const monday = weekStart(now)
  // Built from calendar dates, not 24 h steps, so a DST change doesn't shift days.
  const dayStarts = Array.from({ length: 8 }, (_, i) =>
    new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i).getTime(),
  )
  const byType = new Map<string, number[][]>()
  for (const attempt of attempts) {
    if (UNTIMED_TYPES.has(attempt.exerciseType)) continue
    if (!attempt.correct || !Number.isFinite(attempt.responseMs) || attempt.responseMs < 0) continue
    if (attempt.at < dayStarts[0] || attempt.at >= dayStarts[7]) continue
    const day = dayStarts.findIndex((start, i) => attempt.at >= start && attempt.at < dayStarts[i + 1])
    let days = byType.get(attempt.exerciseType)
    if (!days) byType.set(attempt.exerciseType, (days = Array.from({ length: 7 }, () => [])))
    days[day].push(attempt.responseMs / 1000)
  }
  const series = [...byType]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([exerciseType, days]) => ({
      exerciseType,
      medianSeconds: days.map((secs) => (secs.length ? median(secs) : null)),
    }))
  return { dayStarts, series }
}

/**
 * Exercise types whose response time measures nothing: letting an Inspizient call for someone
 * else pass is right, but its time is just the wait. They are left out of the speed metric.
 */
const UNTIMED_TYPES = new Set(['inspizient-call:other'])

const KNOWN_TYPES: Record<string, string> = {
  'first-exposure': 'New words',
  'flashcard-de-en': 'Flashcards, German to English',
  'flashcard-en-de': 'Flashcards, English to German',
  listening: 'Listening',
  'video-feed-listening': 'Video feed listening',
  'video-lesson-listening': 'Lesson video listening',
  'find-the-place:bar': 'Find the place, bar number',
  'find-the-place:rehearsal': 'Find the place, rehearsal mark',
  'find-the-place:auftakt': 'Find the place, Auftakt',
  'find-the-place:word': 'Find the place, word',
  'inspizient-call': 'Inspizient calls',
  'mark-it-in:strich': 'Mark it in, cut',
  'mark-it-in:atem': 'Mark it in, breath',
  'mark-it-in:fermate': 'Mark it in, fermata',
  'mark-it-in:dynamik': 'Mark it in, dynamic',
  'mark-it-in:radieren': 'Mark it in, rubbing out',
  'mark-it-in:zwei': 'Mark it in, two marks',
  'which-edition:ask': 'Which edition?, asking',
  'which-edition:reconcile': 'Which edition?, your bar number',
}

/** A readable name for an exercise type: known types by name, others from their id (`speed-drill` → `Speed drill`). */
export function exerciseTypeLabel(exerciseType: string): string {
  const known = KNOWN_TYPES[exerciseType]
  if (known) return known
  const words = exerciseType.replace(/[-_]+/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : exerciseType
}

/** Seconds to one decimal place, e.g. `2.4 s`. */
export const formatSeconds = (seconds: number) => `${seconds.toFixed(1)} s`
