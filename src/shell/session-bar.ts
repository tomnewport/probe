import {
  isLessonActive,
  isSessionShown,
  lessonProgress,
  onLessonActiveChange,
  onLessonProgressChange,
  onSessionHeadingChange,
  sessionHeading,
  type LessonProgress,
  type SessionHeading,
} from './lesson'
import { onCue as onAnswerCue, type Cue } from '../feedback/cues'

/** Above this many questions the bar is one continuous track instead of segments. */
export const MAX_SEGMENTS = 24

export interface SessionBarOptions {
  doc: Document
  /** Whether the session screen shows (a lesson, review session or drill under way, or its end screen), its progress, and their changes. */
  lesson?: {
    isLessonActive(): boolean
    onLessonActiveChange(listener: (active: boolean) => void): void
    lessonProgress(): LessonProgress | null
    onLessonProgressChange(listener: (progress: LessonProgress | null) => void): void
    sessionHeading?(): SessionHeading | null
    onSessionHeadingChange?(listener: () => void): void
  }
  /** Whether the activity is over and its end screen shows (the bar full, no count); defaults to the lesson state. */
  isEnded?: () => boolean
  /** Answer cues (right, wrong), so only a right answer's segment swells; defaults to `onCue`. */
  onCue?: (listener: (cue: Cue) => void) => void
}

/**
 * The focused session screen (redesign proposal A, "In a session"): while a lesson, review
 * session or drill is under way, the tab bar and the brand give way to a ✕ that leaves for
 * Today, the activity's title and a line under it (its track or kind, or what the question asks:
 * "German → English"), and its progress: "4 of 12" and a segment per question (finished ones
 * filled, the current one marked; one just finished with a right answer swells). Counts have no noun, whatever the questions are (words,
 * phrases, calls). The header's ⋯ menu stays, so Feedback and Settings are a tap away. The
 * bar's elements are in index.html (`#session-exit`, `#session-bar`), so the ✕ is wired by the
 * shell like any other screen link.
 */
export function mountSessionBar({
  doc,
  lesson = { isLessonActive: isSessionShown, onLessonActiveChange, lessonProgress, onLessonProgressChange, sessionHeading, onSessionHeadingChange },
  onCue = onAnswerCue,
  isEnded = () => isSessionShown() && !isLessonActive(),
}: SessionBarOptions): { refresh(): void } {
  const exit = doc.getElementById('session-exit')
  const bar = doc.getElementById('session-bar')

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }

  // The progress last shown, so the segment just finished can swell.
  let shown: LessonProgress | null = null
  // Whether the last answer was right: only then does the finished segment swell.
  let right = false
  // The segment swelling now, or -1.
  let swelling = -1
  onCue((cue) => {
    if (cue === 'correct') right = true
    else if (cue === 'wrong') right = false
  })

  function refresh(): void {
    const active = lesson.isLessonActive()
    doc.body.classList.toggle('in-session', active)
    // On the end screen the bar is full and the result says how it went: no "10 of 10".
    doc.body.classList.toggle('session-ended', active && isEnded())
    if (exit) exit.hidden = !active
    if (!bar) return
    const named = active ? (lesson.sessionHeading?.() ?? null) : null
    const progress = active ? lesson.lessonProgress() : null
    const same = progress && shown && progress.total === shown.total && progress.done === shown.done
    const advanced = progress && shown && progress.total === shown.total && progress.done === shown.done + 1
    // A re-render with the same progress (e.g. the question line changing) keeps the swell.
    if (advanced) {
      swelling = right ? shown!.done : -1
      right = false
    } else if (!same) swelling = -1
    const justDone = swelling
    shown = progress
    if (!named && !progress) {
      bar.hidden = true
      bar.replaceChildren()
      return
    }
    const parts: HTMLElement[] = []
    if (named) {
      const head = el('div', undefined, 'session-heading')
      head.append(el('p', named.title, 'session-title'))
      if (named.subtitle) head.append(el('p', named.subtitle, 'session-subtitle'))
      parts.push(head)
    }
    if (progress) {
      const { done, total } = progress
      const current = Math.min(done + 1, total)
      const text = `${current} of ${total}`
      const meter = el('div', undefined, 'session-progress')
      meter.setAttribute('role', 'progressbar')
      meter.setAttribute('aria-label', 'Progress')
      meter.setAttribute('aria-valuemin', '0')
      meter.setAttribute('aria-valuemax', String(total))
      meter.setAttribute('aria-valuenow', String(done))
      meter.setAttribute('aria-valuetext', text)
      if (total <= MAX_SEGMENTS) {
        meter.classList.add('session-progress-segments')
        for (let i = 0; i < total; i++) {
          const state = i < done ? 'done' : i === done ? 'now' : 'todo'
          const segment = el('span', undefined, `session-progress-segment session-progress-${state}`)
          // A segment finished with a right answer swells: a soft bulge runs along it (CSS).
          if (i === justDone) segment.classList.add('session-progress-just')
          meter.append(segment)
        }
      } else {
        const fill = el('span', undefined, 'session-progress-fill')
        fill.style.width = `${(done / total) * 100}%`
        meter.append(fill)
      }
      const count = el('p', text, 'session-progress-count')
      count.setAttribute('aria-hidden', 'true')
      parts.push(count, meter)
    }
    bar.replaceChildren(...parts)
    bar.hidden = false
  }

  lesson.onLessonActiveChange(refresh)
  lesson.onLessonProgressChange(refresh)
  lesson.onSessionHeadingChange?.(refresh)
  refresh()
  return { refresh }
}
