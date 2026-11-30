import type { ContentBundle, LessonType } from '../content/schema'
import type { LearnerRepository } from '../learner/repository'
import { setLessonActive } from '../shell/lesson'
import type { NavWindow } from '../shell/navigation'
import { pageTitle } from '../shell/shell'
import { nestedPath, parseHash, type ScreenId } from '../shell/routes'
import {
  resolveRoute,
  summariseSyllabus,
  type LessonStatus,
  type LessonSummary,
  type SyllabusSummary,
  type TrackSummary,
} from './summary'

export type SyllabusContent = Pick<ContentBundle, 'tracks' | 'lessons'>
export type SyllabusRepository = Pick<LearnerRepository, 'listProgress' | 'putProgress'>

export interface SyllabusOptions {
  /** The element inside the Syllabus screen, below its `h1`, that the views render into. */
  root: HTMLElement
  win: Pick<NavWindow, 'location' | 'addEventListener'>
  content: Promise<SyllabusContent>
  repo: Promise<SyllabusRepository>
}

export interface Syllabus {
  /** Call whenever the shell shows a screen; returns when the Syllabus has re-rendered. */
  onScreen(screen: ScreenId): Promise<void>
}

const SCREEN: ScreenId = 'syllabus'

export const typeLabel: Record<LessonType, string> = {
  vocab: 'Vocabulary',
  grammar: 'Grammar',
  conversation: 'Conversation',
  story: 'Story',
  score: 'Score',
}
const statusLabel: Record<LessonStatus, string> = {
  'not-started': 'Not started',
  started: 'In progress',
  completed: 'Done',
}
export const actionLabel: Record<LessonStatus, string> = {
  'not-started': 'Start',
  started: 'Continue',
  completed: 'Repeat',
}

const lessonsDone = (done: number, total: number) => `${done} of ${total} ${total === 1 ? 'lesson' : 'lessons'} done`
export const routeHash = (id: string) => `#/${SCREEN}/${encodeURIComponent(id)}`

/**
 * The Syllabus screen: every track with lessons done / total and the overall
 * percentage (`#/syllabus`), a track's lessons (`#/syllabus/<track id>`), and a
 * lesson (`#/syllabus/<lesson id>`). Opening a lesson records it as started.
 *
 * Nested routes are plain links, so back steps out one level. On a change of
 * view, focus moves to the new view's heading, and the document title names the
 * track or lesson so each history entry can be told apart.
 */
export function mountSyllabus({ root, win, content, repo }: SyllabusOptions): Syllabus {
  const doc = root.ownerDocument
  let token = 0
  let focusPending = false
  let renderedHash: string | null = null

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }
  const link = (href: string, text: string, className?: string) => {
    const a = el('a', text, className)
    a.href = href
    return a
  }
  const para = (...nodes: (Node | string)[]) => {
    const p = el('p')
    p.append(...nodes)
    return p
  }
  const bar = (done: number, total: number) => {
    // The figures are in the text next to it; the bar is decoration.
    const progress = el('progress')
    progress.max = Math.max(total, 1)
    progress.value = done
    progress.setAttribute('aria-hidden', 'true')
    return progress
  }
  const screenLabel = () => root.closest('section')?.querySelector('h1')?.textContent?.trim() || 'Syllabus'
  const setTitle = (...labels: string[]) => {
    doc.title = pageTitle(...labels, screenLabel())
  }
  const heading = (text: string) => {
    const h2 = el('h2', text)
    h2.tabIndex = -1
    return h2
  }

  const tracksView = (summary: SyllabusSummary) => {
    const overall = para(el('strong', `${summary.percent}%`), ` of the course done (${lessonsDone(summary.done, summary.total)})`)
    overall.className = 'syllabus-overall'
    const list = el('ul', undefined, 'syllabus-tracks')
    list.setAttribute('aria-label', 'Tracks')
    for (const t of summary.tracks) {
      const a = link(routeHash(t.track.id), '')
      // Spaces keep the parts apart in the accessible name; flex layout ignores them.
      a.append(el('span', t.track.title, 'syllabus-title'))
      if (t.track.description) a.append(' ', el('span', t.track.description, 'syllabus-description'))
      a.append(' ', el('span', lessonsDone(t.done, t.total), 'syllabus-count'), bar(t.done, t.total))
      const item = el('li')
      item.append(a)
      list.append(item)
    }
    root.replaceChildren(overall, bar(summary.done, summary.total), list)
    setTitle()
    return null
  }

  const trackView = (t: TrackSummary) => {
    const h2 = heading(t.track.title)
    const count = el('p', lessonsDone(t.done, t.total))
    const list = el('ol', undefined, 'syllabus-lessons')
    for (const { lesson, status } of t.lessons) {
      const item = el('li')
      const text = el('span')
      text.append(
        el('span', lesson.title, 'syllabus-title'),
        ' ',
        el('span', `${typeLabel[lesson.type]} · ${statusLabel[status]}`, 'syllabus-count'),
      )
      // Visible action first, then the lesson name for screen readers (WCAG 2.5.3).
      const action = link(routeHash(lesson.id), actionLabel[status], 'syllabus-action')
      action.append(el('span', `: ${lesson.title}`, 'visually-hidden'))
      item.append(text, action)
      list.append(item)
    }
    root.replaceChildren(para(link(`#/${SCREEN}`, 'All tracks', 'syllabus-up')), h2, count, bar(t.done, t.total), list)
    setTitle(t.track.title)
    return h2
  }

  const lessonView = (t: TrackSummary, { lesson }: LessonSummary, position: number) => {
    const h2 = heading(lesson.title)
    const items = lesson.itemIds.length
    root.replaceChildren(
      para(link(routeHash(t.track.id), t.track.title, 'syllabus-up')),
      h2,
      el('p', `Lesson ${position} of ${t.total} · ${typeLabel[lesson.type]} · ${items} ${items === 1 ? 'item' : 'items'}`),
      el('p', 'The exercises for this lesson aren’t available yet.'),
    )
    setTitle(lesson.title)
    return h2
  }

  async function render(focus: boolean): Promise<void> {
    const mine = ++token
    focusPending ||= focus
    renderedHash = win.location.hash
    let target: HTMLElement | null
    let inLesson = false
    try {
      const [bundle, learner] = await Promise.all([content, repo])
      const progress = await learner.listProgress()
      if (mine !== token) return
      const summary = summariseSyllabus(bundle, progress)
      const route = resolveRoute(summary, nestedPath(win.location.hash))
      if (route.view === 'lesson' && route.lesson.status === 'not-started') {
        await learner.putProgress({ id: route.lesson.lesson.id, status: 'started' })
        if (mine !== token) return
        route.lesson.status = 'started'
      }
      inLesson = route.view === 'lesson'
      target =
        route.view === 'tracks'
          ? tracksView(summary)
          : route.view === 'track'
            ? trackView(route.track)
            : lessonView(route.track, route.lesson, route.position)
    } catch {
      if (mine !== token) return
      root.replaceChildren(el('p', 'The syllabus is unavailable right now.'))
      setTitle()
      target = null
    }
    setLessonActive(inLesson)
    if (focusPending) {
      focusPending = false
      const h = target ?? root.closest('section')?.querySelector<HTMLElement>('h1')
      if (h) {
        h.tabIndex = -1
        h.focus()
      }
    }
  }

  // Links between the Syllabus views, and back/forward between them.
  const onLocation = () => {
    if (parseHash(win.location.hash) !== SCREEN || win.location.hash === renderedHash) return
    void render(true)
  }
  win.addEventListener('popstate', onLocation)
  win.addEventListener('hashchange', onLocation)

  return {
    onScreen(screen) {
      if (screen === SCREEN) return render(false)
      // Leaving the Syllabus (for Settings or another tab) ends any open lesson.
      token++
      focusPending = false
      renderedHash = null
      setLessonActive(false)
      return Promise.resolve()
    },
  }
}
