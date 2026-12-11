import {
  isLessonActive,
  lessonProgress,
  onLessonActiveChange,
  onLessonProgressChange,
  onSessionHeadingChange,
  sessionHeading,
  type LessonProgress,
  type SessionHeading,
} from './lesson'

/** Above this many questions the bar is one continuous track instead of segments. */
export const MAX_SEGMENTS = 24

export interface SessionBarOptions {
  doc: Document
  /** Whether a lesson, review session or drill is under way, its progress, and their changes. */
  lesson?: {
    isLessonActive(): boolean
    onLessonActiveChange(listener: (active: boolean) => void): void
    lessonProgress(): LessonProgress | null
    onLessonProgressChange(listener: (progress: LessonProgress | null) => void): void
    sessionHeading?(): SessionHeading | null
    onSessionHeadingChange?(listener: () => void): void
  }
}

/**
 * The focused session screen (redesign proposal A, "In a session"): while a lesson, review
 * session or drill is under way, the tab bar and the brand give way to a ✕ that leaves for
 * Today, the activity's title and a line under it (its track or kind, or what the question asks:
 * "German → English"), and its progress: "4 of 12" and a segment per question (finished ones
 * filled, the current one marked; the one just finished pops a tick). Counts have no noun, whatever the questions are (words,
 * phrases, calls). The header's ⋯ menu stays, so Feedback and Settings are a tap away. The
 * bar's elements are in index.html (`#session-exit`, `#session-bar`), so the ✕ is wired by the
 * shell like any other screen link.
 */
export function mountSessionBar({
  doc,
  lesson = { isLessonActive, onLessonActiveChange, lessonProgress, onLessonProgressChange, sessionHeading, onSessionHeadingChange },
}: SessionBarOptions): { refresh(): void } {
  const exit = doc.getElementById('session-exit')
  const bar = doc.getElementById('session-bar')

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }

  // The progress last shown, so the segment just finished can play its tick.
  let shown: LessonProgress | null = null

  function refresh(): void {
    const active = lesson.isLessonActive()
    doc.body.classList.toggle('in-session', active)
    if (exit) exit.hidden = !active
    if (!bar) return
    const named = active ? (lesson.sessionHeading?.() ?? null) : null
    const progress = active ? lesson.lessonProgress() : null
    const justDone = progress && shown && progress.total === shown.total && progress.done === shown.done + 1 ? shown.done : -1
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
          if (i === justDone) {
            // A tick pops up from the segment just finished, then fades (CSS; still under reduced motion).
            segment.classList.add('session-progress-just')
            segment.append(el('span', '✓', 'session-progress-tick'))
          }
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
