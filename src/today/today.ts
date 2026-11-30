import type { LearnerRepository } from '../learner/repository'
import { dueCount } from '../learner/scheduler'
import type { ScreenId } from '../shell/routes'
import { actionLabel, routeHash, typeLabel, type SyllabusContent } from '../syllabus/syllabus'
import { planToday, type TodayPlan } from './plan'

export type TodayRepository = Pick<LearnerRepository, 'listProgress' | 'listDueReviews'>

export interface TodayOptions {
  /** The element inside the Today screen, below its `h1`, that the plan renders into. */
  root: HTMLElement
  content: Promise<SyllabusContent>
  repo: Promise<TodayRepository>
  /** The clock, in epoch ms (tests pass a fixed one). */
  now?: () => number
}

export interface Today {
  /** Call whenever the shell shows a screen; returns when Today has re-rendered. */
  onScreen(screen: ScreenId): Promise<void>
}

const SCREEN: ScreenId = 'today'
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * The Today screen: progress on today's goal, then one card each for the next
 * Learn lesson, a Speed drill and the reviews due.
 *
 * The Learn card starts (or continues) its lesson in one tap, through the
 * Syllabus lesson route. Speed drills (#35) and review sessions don't exist
 * yet, so those cards say so instead of offering a start; the review count is
 * real. Everything comes from the precached content bundle and IndexedDB, so
 * the screen works offline. It re-renders each time it is shown, and when the
 * app comes back to the foreground while Today is showing (an installed PWA is
 * usually resumed, not reopened), so the plan follows the learner's progress
 * and the date.
 */
export function mountToday({ root, content, repo, now = Date.now }: TodayOptions): Today {
  const doc = root.ownerDocument
  let token = 0
  let current: ScreenId | undefined

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }
  const card = (id: string, title: string, ...body: Node[]) => {
    const section = el('section', undefined, 'today-card')
    const h2 = el('h2', title)
    h2.id = `today-${id}-title`
    section.setAttribute('aria-labelledby', h2.id)
    section.append(h2, ...body)
    return section
  }

  const goalView = ({ goal }: TodayPlan) => {
    const progress = el('progress')
    // The figures are in the text; the bar is decoration.
    progress.max = goal.total
    progress.value = goal.done
    progress.setAttribute('aria-hidden', 'true')
    const list = el('ul', undefined, 'today-goal-parts')
    const part = (label: string, done: boolean) => {
      const li = el('li', undefined, done ? 'today-done' : undefined)
      li.append(el('span', label), ' ', el('span', done ? 'Done' : 'Not yet', 'today-part-status'))
      list.append(li)
    }
    part('Learn one lesson', goal.lessonDone)
    part('Clear due reviews', goal.reviewsCleared)
    const summary = el('p', goal.done === goal.total ? 'Goal reached' : `${goal.done} of ${goal.total} done`, 'today-goal-summary')
    return card('goal', 'Today’s goal', summary, progress, list)
  }

  const learnView = ({ nextLesson }: TodayPlan) => {
    if (!nextLesson) return card('learn', 'Learn', el('p', 'You’ve done every lesson in the course.'))
    const { track, lesson, status } = nextLesson
    const action = el('a', undefined, 'today-action')
    action.href = routeHash(lesson.id)
    // Visible action first, then the lesson name for screen readers (WCAG 2.5.3).
    // Both sit in one inline span: the link is a flex container, and a hidden
    // span as its own flex item makes browsers name it "Start : …".
    const label = el('span', actionLabel[status])
    label.append(el('span', `: ${lesson.title}`, 'visually-hidden'))
    action.append(label)
    return card(
      'learn',
      'Learn',
      el('p', lesson.title, 'today-item-title'),
      el('p', `${track.title} · ${typeLabel[lesson.type]}`, 'today-item-detail'),
      action,
    )
  }

  const speedView = () => card('speed', 'Speed drill', el('p', 'Speed drills are coming.'))

  const reviewsView = ({ reviewsDue }: TodayPlan) =>
    reviewsDue === 0
      ? card('reviews', 'Reviews', el('p', 'No reviews due.'))
      : card(
          'reviews',
          'Reviews',
          el('p', `${plural(reviewsDue, 'review', 'reviews')} due`, 'today-item-title'),
          el('p', 'Review sessions are coming.', 'today-item-detail'),
        )

  async function render(): Promise<void> {
    const mine = ++token
    try {
      const at = now()
      const [bundle, learner] = await Promise.all([content, repo])
      const [progress, due] = await Promise.all([learner.listProgress(), dueCount(learner, at)])
      if (mine !== token) return
      const plan = planToday(bundle, progress, due, at)
      root.replaceChildren(goalView(plan), learnView(plan), speedView(), reviewsView(plan))
    } catch {
      if (mine !== token) return
      root.replaceChildren(el('p', 'Today’s plan is unavailable right now.'))
    }
  }

  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible' && current === SCREEN) void render()
  })

  return {
    onScreen(screen) {
      current = screen
      if (screen === SCREEN) return render()
      token++
      return Promise.resolve()
    },
  }
}
