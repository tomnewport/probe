import type { ContentBundle, Lesson, Track } from '../content/schema'
import { isPlayable } from '../learn/playable'
import type { Progress } from '../learner/repository'

export type LessonStatus = 'not-started' | 'started' | 'completed'

export interface LessonSummary {
  lesson: Lesson
  status: LessonStatus
  /** False for a lesson type with no player yet (see `isPlayable`): shown as "Coming soon". */
  playable: boolean
}

export interface TrackSummary {
  track: Track
  lessons: LessonSummary[]
  /** Playable lessons completed. */
  done: number
  /** Playable lessons. */
  total: number
  /** Lessons with no player yet, not counted in `total`. */
  comingSoon: number
}

export interface SyllabusSummary {
  tracks: TrackSummary[]
  /** Playable lessons completed across the course (each lesson counted once). */
  done: number
  /** Playable lessons across the course. */
  total: number
  /** Lessons across the course with no player yet, not counted in `total`. */
  comingSoon: number
  /** Whole percent of playable lessons completed, rounded down so 100 means every playable lesson is done. */
  percent: number
}

/**
 * The course as the Syllabus screen shows it: every track in content order with its
 * lessons and how many are done, plus the overall figure. Only playable lessons are
 * counted, so finishing every lesson that can be played shows 100%.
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
  const unplayable = new Set<string>()
  let done = 0
  const tracks = content.tracks.map((track): TrackSummary => {
    const items = track.lessonIds.flatMap((id): LessonSummary[] => {
      const lesson = lessons.get(id)
      return lesson ? [{ lesson, status: status.get(id) ?? 'not-started', playable: isPlayable(lesson) }] : []
    })
    const playable = items.filter((l) => l.playable)
    for (const { lesson, status } of playable) {
      if (counted.has(lesson.id)) continue
      counted.add(lesson.id)
      if (status === 'completed') done++
    }
    for (const l of items) if (!l.playable) unplayable.add(l.lesson.id)
    return {
      track,
      lessons: items,
      done: playable.filter((l) => l.status === 'completed').length,
      total: playable.length,
      comingSoon: items.length - playable.length,
    }
  })
  const total = counted.size
  return { tracks, done, total, comingSoon: unplayable.size, percent: total === 0 ? 0 : Math.floor((done / total) * 100) }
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
