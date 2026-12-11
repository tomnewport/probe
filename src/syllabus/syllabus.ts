import type { ContentBundle, LessonType } from '../content/schema'
import type { LearnerRepository } from '../learner/repository'
import { lessonFlow, playLesson, type LessonContent, type LessonRepository, type LessonServices, type LessonSession } from '../learn/lesson-player'
import { setLessonActive, setLessonProgress, setSessionHeading, typingIn, setLessonEnded } from '../shell/lesson'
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
  /** The content bundle: the syllabus, and the records a lesson's exercises are made of. */
  content: Promise<LessonContent>
  /** Progress for the syllabus; attempts, reviews and settings for lessons and the checkpoint. */
  repo: Promise<LessonRepository>
  /** Audio, recording and rewards for lessons. */
  lessons?: LessonServices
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
/** Said of lessons that have no player yet, which the counts leave out. */
export const COMING_SOON = 'Coming soon'
/** Action on a lesson with no player yet: opening it says it is coming soon. */
export const COMING_SOON_ACTION = 'View'
const lessonsToCome = (n: number) => `${n} more ${n === 1 ? 'lesson' : 'lessons'} coming soon`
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
export function mountSyllabus({ root, win, content, repo, lessons = {} }: SyllabusOptions): Syllabus {
  const doc = root.ownerDocument
  let token = 0
  // The lesson being played, if a lesson view is shown.
  let session: LessonSession | null = null
  const endSession = () => {
    session?.dispose()
    session = null
  }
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
    if (summary.comingSoon) overall.append(' ', el('span', `${lessonsToCome(summary.comingSoon)}.`, 'syllabus-coming-soon'))
    overall.className = 'syllabus-overall'
    const list = el('ul', undefined, 'syllabus-tracks')
    list.setAttribute('aria-label', 'Tracks')
    for (const t of summary.tracks) {
      const a = link(routeHash(t.track.id), '')
      // Spaces keep the parts apart in the accessible name; flex layout ignores them.
      a.append(el('span', t.track.title, 'syllabus-title'))
      if (t.track.description) a.append(' ', el('span', t.track.description, 'syllabus-description'))
      a.append(' ', el('span', lessonsDone(t.done, t.total), 'syllabus-count'))
      if (t.comingSoon) a.append(' ', el('span', lessonsToCome(t.comingSoon), 'syllabus-count syllabus-coming-soon'))
      a.append(bar(t.done, t.total))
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
    const count = el('p')
    count.append(el('span', lessonsDone(t.done, t.total)))
    if (t.comingSoon) count.append(' · ', el('span', lessonsToCome(t.comingSoon), 'syllabus-coming-soon'))
    const list = el('ol', undefined, 'syllabus-lessons')
    for (const { lesson, status, playable } of t.lessons) {
      const item = el('li')
      const text = el('span')
      text.append(
        el('span', lesson.title, 'syllabus-title'),
        ' ',
        el('span', `${typeLabel[lesson.type]} · ${playable ? statusLabel[status] : COMING_SOON}`, 'syllabus-count'),
      )
      // Visible action first, then the lesson name for screen readers (WCAG 2.5.3).
      const action = link(routeHash(lesson.id), playable ? actionLabel[status] : COMING_SOON_ACTION, 'syllabus-action')
      action.append(el('span', `: ${lesson.title}`, 'visually-hidden'))
      item.append(text, action)
      list.append(item)
    }
    root.replaceChildren(para(link(`#/${SCREEN}`, 'All tracks', 'syllabus-up')), h2, count, bar(t.done, t.total), list)
    setTitle(t.track.title)
    return h2
  }

  const lessonView = (t: TrackSummary, { lesson }: LessonSummary, position: number, bundle: LessonContent, learner: LessonRepository) => {
    const h2 = heading(lesson.title)
    const items = lesson.itemIds.length
    const header = el('header', undefined, 'syllabus-lesson-header')
    const back = link(routeHash(t.track.id), t.track.title, 'syllabus-up')
    back.setAttribute('aria-label', `${t.track.title} track`)
    const arrow = el('span', '‹')
    arrow.setAttribute('aria-hidden', 'true')
    back.prepend(arrow)
    header.append(
      back,
      h2,
      el('p', `Lesson ${position} of ${t.lessons.length} · ${typeLabel[lesson.type]} · ${items} ${items === 1 ? 'item' : 'items'}`),
    )
    const exercises = el('div', undefined, 'lesson-exercises')
    // No count until the lesson's player reports one (not while its scene plays).
    setLessonProgress(null)
    setSessionHeading({ title: lesson.title, subtitle: t.track.title })
    root.replaceChildren(header, exercises)
    setTitle(lesson.title)
    const current = playLesson({
      ...lessons,
      root: exercises,
      lesson,
      content: bundle,
      repo: learner,
      // The lesson is over: nothing to interrupt on the checkpoint.
      // The checkpoint stays under the session header until the learner leaves it.
      onComplete: () => {
        if (session === current) setLessonEnded()
      },
    })
    session = current
    return { h2, ready: current.ready }
  }

  async function render(focus: boolean): Promise<void> {
    const mine = ++token
    focusPending ||= focus
    renderedHash = win.location.hash
    let target: HTMLElement | null
    let inLesson = false
    endSession()
    try {
      const [bundle, learner] = await Promise.all([content, repo])
      const progress = await learner.listProgress()
      if (mine !== token) return
      const summary = summariseSyllabus(bundle, progress)
      const route = resolveRoute(summary, nestedPath(win.location.hash))
      // A lesson with no exercises (one whose records are missing) has nothing to
      // interrupt and can't be finished, so it isn't marked started or active.
      const playable = route.view === 'lesson' && lessonFlow(route.lesson.lesson, bundle).kind !== 'unavailable'
      if (playable && route.lesson.status === 'not-started') {
        await learner.putProgress({ id: route.lesson.lesson.id, status: 'started' })
        if (mine !== token) return
        route.lesson.status = 'started'
      }
      inLesson = playable
      if (route.view === 'lesson') {
        const view = lessonView(route.track, route.lesson, route.position, bundle, learner)
        target = view.h2
        // Focus the heading once the first exercise is on screen, so it doesn't take focus after.
        await view.ready
        if (mine !== token) return
      } else {
        target = route.view === 'tracks' ? tracksView(summary) : trackView(route.track)
      }
    } catch {
      if (mine !== token) return
      root.replaceChildren(el('p', 'The syllabus is unavailable right now.'))
      setTitle()
      target = null
    }
    setLessonActive(inLesson)
    if (focusPending) {
      focusPending = false
      // A card that asks for typing keeps focus on its field (see typingIn).
      if (typingIn(root)) return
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
      endSession()
      setLessonActive(false)
      return Promise.resolve()
    },
  }
}
