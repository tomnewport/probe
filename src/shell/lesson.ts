/**
 * Whether the learner is in the middle of a lesson. Lesson screens set it; the shell
 * reads it to hold back anything that would interrupt (such as the reload prompt).
 */
const changes = new EventTarget()
let active = false
// The activity is over and its end screen is up: still the session screen, nothing to interrupt.
let ended = false

export const isLessonActive = (): boolean => active

/**
 * Whether the session screen is showing: while a lesson, review session or drill is under way,
 * and on its end screen until the learner leaves it.
 */
export const isSessionShown = (): boolean => active || ended

/** Call with true when a lesson starts and false when the learner leaves it (or its end screen). */
export function setLessonActive(value: boolean): void {
  const leavingEnd = !value && ended
  ended = false
  if (value === active && !leavingEnd) return
  active = value
  // An ended lesson keeps no count. (A starting one may already have reported its count, as
  // screens mark the lesson active once its first question is on screen.)
  if (!value && progress) {
    progress = null
    progressChanges.dispatchEvent(new Event('change'))
  }
  changes.dispatchEvent(new Event('change'))
}

/**
 * Call when the activity ends and shows its result: the session screen stays (its title, and
 * the progress bar full) until the learner leaves, but the lesson is no longer active, so a
 * reload prompt may show.
 */
export function setLessonEnded(): void {
  if (ended && !active) return
  active = false
  ended = true
  if (progress) {
    progress = { done: progress.total, total: progress.total }
    progressChanges.dispatchEvent(new Event('change'))
  }
  questionLine = null
  headingChanges.dispatchEvent(new Event('change'))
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

/**
 * Whether a text field inside `root` has focus and takes typing. Screens that would otherwise
 * move focus to their heading leave it there, so the phone keyboard opens with the question
 * instead of after a tap, and the page isn't laid out twice.
 */
export function typingIn(root: HTMLElement): boolean {
  const active = root.ownerDocument.activeElement
  return (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) && root.contains(active) && !active.readOnly
}

/** What the session header names: the activity, and a line under it. */
export interface SessionHeading {
  /** The activity, e.g. a lesson's title, "Reviews" or a drill's name. */
  title: string
  /** Its kind or place, e.g. the lesson's track or "Speed drill". */
  subtitle?: string
}

const headingChanges = new EventTarget()
let heading: SessionHeading | null = null
let questionLine: string | null = null

/** The header's title and subtitle: the question's own line (e.g. "German → English") if it has one. */
export const sessionHeading = (): SessionHeading | null =>
  heading && { title: heading.title, subtitle: questionLine ?? heading.subtitle }

/** Screens name the activity under way as it starts. */
export function setSessionHeading(value: SessionHeading | null): void {
  heading = value
  questionLine = null
  headingChanges.dispatchEvent(new Event('change'))
}

/** Players set what the current question asks for ("New word", "German → English"), or null. */
export function setQuestionLine(value: string | null): void {
  if (value === questionLine) return
  questionLine = value
  headingChanges.dispatchEvent(new Event('change'))
}

export function onSessionHeadingChange(listener: () => void): void {
  headingChanges.addEventListener('change', listener)
}
