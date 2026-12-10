import { drillHash } from '../minigames/speed'
import { hashFor } from '../shell/routes'
import { routeHash } from '../syllabus/syllabus'
import type { TodayPlan } from './plan'

/**
 * The one action under today's goal (#175): what to do next to finish it. The main goal
 * comes first (the next lesson, or a listening drill), then the reviews due. Null once the
 * goal is reached, so a completed goal shows no stale button. Every action uses an
 * existing route: a Syllabus lesson, the listening drill, or the review session.
 */
export interface GoalAction {
  /** Which part of the goal it works on. */
  kind: 'lesson' | 'listening' | 'reviews'
  /** The button's visible text, naming the activity, e.g. "Start reviews". */
  label: string
  /** The accessible name: starts with the label (WCAG 2.5.3), then adds what it opens. */
  name: string
  href: string
  /** What remains, e.g. "Reviews are the last step: 12 due." */
  note: string
}

/** The listening drill's id in `SPEED_DRILLS`. */
const LISTENING_DRILL_ID = 'listening'
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function goalAction({ goal, goalLesson, reviewsDue }: Pick<TodayPlan, 'goal' | 'goalLesson' | 'reviewsDue'>): GoalAction | null {
  if (goal.done >= goal.total) return null
  const { main, mainDone } = goal
  const left = main.target - mainDone
  const reviews = plural(reviewsDue, 'review', 'reviews')
  // While the main goal is open, the note also says the reviews wait after it.
  const then = goal.reviewsCleared ? '' : `, then ${reviews}`

  if (left > 0 && main.kind === 'listening') {
    const label = 'Start listening drill'
    return {
      kind: 'listening',
      label,
      name: label,
      href: drillHash(LISTENING_DRILL_ID),
      note: `${plural(left, 'listening drill', 'listening drills')} left${then}.`,
    }
  }
  if (left > 0 && goalLesson) {
    const label = goalLesson.status === 'started' ? 'Continue lesson' : 'Start lesson'
    return {
      kind: 'lesson',
      label,
      name: `${label}: ${goalLesson.lesson.title}`,
      href: routeHash(goalLesson.lesson.id),
      note: `${plural(left, 'lesson', 'lessons')} left${then}.`,
    }
  }
  if (!goal.reviewsCleared) {
    const label = 'Start reviews'
    return {
      kind: 'reviews',
      label,
      name: `${label}: ${reviews} due`,
      href: hashFor('reviews'),
      note: left > 0 ? `${reviews} due.` : `Reviews are the last step: ${reviews} due.`,
    }
  }
  return null
}

/**
 * The action as a block to put directly under the goal: the note, then a primary
 * button-styled link. `className` adds the screen's own class.
 */
export function goalActionView(doc: Document, action: GoalAction, className?: string): HTMLElement {
  const wrap = doc.createElement('div')
  wrap.className = className ? `goal-next ${className}` : 'goal-next'
  wrap.dataset.kind = action.kind
  const note = doc.createElement('p')
  note.className = 'goal-next-note'
  note.textContent = action.note
  const link = doc.createElement('a')
  link.className = 'goal-next-action'
  link.href = action.href
  link.textContent = action.label
  if (action.name !== action.label) link.setAttribute('aria-label', action.name)
  wrap.append(note, link)
  return wrap
}
