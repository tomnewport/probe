import type { ContentBundle, Lesson, Track } from '../content/schema'
import type { Progress } from '../learner/repository'

export type LessonStatus = 'not-started' | 'started' | 'completed'

export interface LessonSummary {
  lesson: Lesson
  status: LessonStatus
}

export interface TrackSummary {
  track: Track
  lessons: LessonSummary[]
  /** Lessons completed. */
  done: number
  total: number
}

export interface SyllabusSummary {
  tracks: TrackSummary[]
  /** Lessons completed across the course (each lesson counted once). */
  done: number
  total: number
  /** Whole percent of lessons completed, rounded down so 100 means every lesson is done. */
  percent: number
}

/**
 * The course as the Syllabus screen shows it: every track in content order with its
 * lessons and how many are done, plus the overall figure.
 *
 * Everything comes from the content bundle and the learner's progress records (keyed
 * by lesson id), so new tracks appear without code changes.
 */
export function summariseSyllabus(
  content: Pick<ContentBundle, 'tracks' | 'lessons'>,
  progress: Iterable<Pick<Progress, 'id' | 'status'>>,
): SyllabusSummary {
  const lessons = new Map(content.lessons.map((l) => [l.id, l]))
  const status = new Map<string, LessonStatus>()
  for (const p of progress) status.set(p.id, p.status)

  const counted = new Set<string>()
  let done = 0
  const tracks = content.tracks.map((track): TrackSummary => {
    const items = track.lessonIds.flatMap((id) => {
      const lesson = lessons.get(id)
      return lesson ? [{ lesson, status: status.get(id) ?? 'not-started' }] : []
    })
    for (const { lesson, status } of items) {
      if (counted.has(lesson.id)) continue
      counted.add(lesson.id)
      if (status === 'completed') done++
    }
    return {
      track,
      lessons: items,
      done: items.filter((l) => l.status === 'completed').length,
      total: items.length,
    }
  })
  const total = counted.size
  return { tracks, done, total, percent: total === 0 ? 0 : Math.floor((done / total) * 100) }
}

/** The track or lesson a syllabus route names (ids are unique across the bundle). */
export type SyllabusRoute =
  | { view: 'tracks' }
  | { view: 'track'; track: TrackSummary }
  | { view: 'lesson'; track: TrackSummary; lesson: LessonSummary; position: number }

export function resolveRoute(summary: SyllabusSummary, path: readonly string[]): SyllabusRoute {
  const id = path[0]
  if (id === undefined) return { view: 'tracks' }
  for (const track of summary.tracks) {
    if (track.track.id === id) return { view: 'track', track }
  }
  for (const track of summary.tracks) {
    const index = track.lessons.findIndex((l) => l.lesson.id === id)
    if (index >= 0) return { view: 'lesson', track, lesson: track.lessons[index], position: index + 1 }
  }
  return { view: 'tracks' }
}
