/**
 * Whether the learner is in the middle of a lesson. Lesson screens set it; the shell
 * reads it to hold back anything that would interrupt (such as the reload prompt).
 */
const changes = new EventTarget()
let active = false

export const isLessonActive = (): boolean => active

/** Call with true when a lesson starts and false when it ends or the learner leaves it. */
export function setLessonActive(value: boolean): void {
  if (value === active) return
  active = value
  // An ended lesson keeps no count. (A starting one may already have reported its count, as
  // screens mark the lesson active once its first question is on screen.)
  if (!value && progress) {
    progress = null
    progressChanges.dispatchEvent(new Event('change'))
  }
  changes.dispatchEvent(new Event('change'))
}

export function onLessonActiveChange(listener: (active: boolean) => void): void {
  changes.addEventListener('change', () => listener(active))
}

/** How far through the lesson, review session or drill under way the learner is. */
export interface LessonProgress {
  /** Questions (words, phrases, calls…) finished. */
  done: number
  total: number
}

const progressChanges = new EventTarget()
let progress: LessonProgress | null = null

export const lessonProgress = (): LessonProgress | null => progress

/**
 * Players call this as each question is shown or finished, so the session bar can show
 * "4 of 12" and a segment per question. Null clears it (e.g. while a scene plays).
 */
export function setLessonProgress(value: LessonProgress | null): void {
  if (value && progress && value.done === progress.done && value.total === progress.total) return
  progress = value && value.total > 0 ? { done: Math.min(Math.max(value.done, 0), value.total), total: value.total } : null
  progressChanges.dispatchEvent(new Event('change'))
}

export function onLessonProgressChange(listener: (progress: LessonProgress | null) => void): void {
  progressChanges.addEventListener('change', () => listener(progress))
}
