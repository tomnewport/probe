import { minutesText } from '../today/session-view'
import { sessionSegments, type SegmentKind, type SessionLog, type SessionPlan } from '../today/session'
import { isLessonActive, onLessonActiveChange } from './lesson'
import { nestedPath, parseHash } from './routes'

/** What the bar needs from today's plan. */
export interface SessionBarPlan {
  session: Pick<SessionPlan, 'minutesDone' | 'minutesTarget'>
  log: SessionLog
  lessonsToday: number
  reviewsDue: number
}

export interface SessionBarOptions {
  doc: Document
  win: Pick<Window, 'location' | 'addEventListener'>
  /** Today's plan, read afresh each time the bar is shown. */
  plan: () => Promise<SessionBarPlan>
  /** Speed drill ids; any other id under `#/speed/` is a bonus game. */
  drillIds: ReadonlySet<string>
  /** Whether a lesson, review session or drill is under way, and when that changes. */
  lesson?: { isLessonActive(): boolean; onLessonActiveChange(listener: (active: boolean) => void): void }
}

/** The part of the session a screen plays, from its hash. */
export function segmentFor(hash: string, drillIds: ReadonlySet<string>): SegmentKind | null {
  switch (parseHash(hash)) {
    case 'syllabus':
      return 'lesson'
    case 'reviews':
      return 'warm-up'
    case 'speed': {
      const id = nestedPath(hash)[0]
      if (id === undefined) return null
      return drillIds.has(id) ? 'speed' : 'bonus'
    }
    default:
      return null
  }
}

/**
 * The focused session screen (redesign proposal A, "In a session"): while a lesson, review
 * session or drill is under way, the tab bar and the brand give way to a ✕ that leaves for
 * Today, the day's minutes ("Session · 15 of 30 min") and four segments showing where the
 * learner is: warm-up, lesson, Speed, bonus. The header's ⋯ menu stays, so Feedback and
 * Settings are still a tap away. The bar's elements are in index.html (`#session-exit`,
 * `#session-bar`), so the ✕ is wired by the shell like any other screen link.
 */
export function mountSessionBar({ doc, win, plan, drillIds, lesson = { isLessonActive, onLessonActiveChange } }: SessionBarOptions): {
  refresh(): Promise<void>
} {
  const exit = doc.getElementById('session-exit')
  const bar = doc.getElementById('session-bar')
  let token = 0

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }

  const hide = () => {
    doc.body.classList.remove('in-session')
    if (exit) exit.hidden = true
    if (bar) bar.hidden = true
  }

  async function refresh(): Promise<void> {
    const mine = ++token
    if (!lesson.isLessonActive()) {
      hide()
      return
    }
    doc.body.classList.add('in-session')
    if (exit) exit.hidden = false
    if (!bar) return
    let data: SessionBarPlan
    try {
      data = await plan()
    } catch {
      if (mine === token) bar.hidden = true
      return
    }
    if (mine !== token || !lesson.isLessonActive()) return
    const minutes = el('p', `Session · ${minutesText(data.session).replace(/ today$/, '')}`, 'session-bar-minutes')
    const list = el('ol', undefined, 'session-segments')
    list.setAttribute('aria-label', 'Today’s session')
    for (const segment of sessionSegments(data, segmentFor(win.location.hash, drillIds))) {
      const item = el('li', undefined, `session-segment session-segment-${segment.state}`)
      item.dataset.kind = segment.kind
      const state = segment.state === 'now' ? 'now' : segment.state === 'done' ? 'done' : 'to do'
      item.append(el('span', `${segment.label}: ${state}`, 'visually-hidden'))
      if (segment.state === 'now') item.setAttribute('aria-current', 'step')
      list.append(item)
    }
    bar.replaceChildren(minutes, list)
    bar.hidden = false
  }

  lesson.onLessonActiveChange(() => void refresh())
  win.addEventListener('hashchange', () => void refresh())
  hide()
  return { refresh }
}
