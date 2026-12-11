import type { SessionPlan, SessionStep } from './session'

/**
 * The session's progress and its Continue button, as Today shows it (`full`) and as the
 * screens that end a step show it (the lesson checkpoint, the reviews summary, a finished
 * Speed drill): minutes in one unit ("12 of 30 min today"), then one button that plays the
 * next step. Today also lists the next steps, so the learner can see what Continue will play.
 */
export interface SessionViewOptions {
  /** Heading level of the block's title: 2 on Today, 3 inside another screen's result. */
  level?: 2 | 3
  /** Lists the next steps under the button (Today). */
  full?: boolean
  /** An id prefix, so two blocks never share ids. */
  id?: string
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

const kindLabel: Record<SessionStep['kind'], string> = {
  reviews: 'Reviews',
  lesson: 'Learn',
  speed: 'Speed',
  video: 'Video',
  bonus: 'Bonus',
}

/** "Continue: <title>", the button's accessible name (it starts with the visible label, WCAG 2.5.3). */
export const continueName = (step: SessionStep) =>
  `Continue: ${step.title}, ${step.detail.charAt(0).toLowerCase()}${step.detail.slice(1)}`

/** The minutes as text, e.g. "12 of 30 min today". */
export const minutesText = (plan: Pick<SessionPlan, 'minutesDone' | 'minutesTarget'>) =>
  `${plan.minutesDone} of ${plan.minutesTarget} min today`

/** What's left, e.g. "18 minutes to go" or "Today’s minutes are done". */
export function statusText(plan: Pick<SessionPlan, 'minutesDone' | 'minutesTarget' | 'reached'>): string {
  if (plan.reached) return 'Today’s minutes are done. Keep going if you like.'
  return `${plural(plan.minutesTarget - plan.minutesDone, 'minute', 'minutes')} to go`
}

export function sessionView(doc: Document, plan: SessionPlan, { level = 2, full = false, id = 'session' }: SessionViewOptions = {}): HTMLElement {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }
  const section = el('section', undefined, full ? 'session session-full' : 'session')
  const title = el(level === 2 ? 'h2' : 'h3', 'Today’s practice')
  title.id = `${id}-title`
  section.setAttribute('aria-labelledby', title.id)
  section.dataset.reached = String(plan.reached)

  const share = plan.minutesTarget > 0 ? Math.min(1, plan.minutesDone / plan.minutesTarget) : 1
  const meter = el('div', undefined, 'session-ring')
  // The figures are in the text beside it; the ring is decoration.
  meter.setAttribute('aria-hidden', 'true')
  const pct = `${Math.round(share * 100)}%`
  meter.style.background = `conic-gradient(var(--wine) 0 ${pct}, var(--track) ${pct} 100%)`
  const figure = el('div', undefined, 'session-ring-inner')
  figure.append(el('b', String(plan.minutesDone)), el('span', `of ${plan.minutesTarget} min`))
  meter.append(figure)

  const minutes = el('p', minutesText(plan), 'session-minutes')
  const status = el('p', statusText(plan), 'session-status')
  section.append(title, meter, minutes, status)

  const [next] = plan.steps
  if (!next) {
    section.append(el('p', 'Nothing to practise right now.', 'session-empty'))
    return section
  }
  const go = el('a', 'Continue', 'session-continue')
  go.href = next.href
  go.dataset.kind = next.kind
  go.setAttribute('aria-label', continueName(next))
  section.append(go)

  const steps = full ? plan.steps : [next]
  const list = el('ol', undefined, 'session-steps')
  const listTitle = el(level === 2 ? 'h3' : 'h4', full ? 'Next in your session' : 'Next')
  listTitle.id = `${id}-steps-title`
  list.setAttribute('aria-labelledby', listTitle.id)
  for (const step of steps) {
    const li = el('li', undefined, `session-step session-step-${step.kind}`)
    li.append(
      el('span', kindLabel[step.kind], 'session-step-kind'),
      el('span', step.title, 'session-step-title'),
      el('span', `${step.detail} · ${step.minutes} min`, 'session-step-detail'),
    )
    list.append(li)
  }
  section.append(listTitle, list)
  return section
}
