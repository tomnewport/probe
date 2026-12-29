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


const kindLabel: Record<SessionStep['kind'], string> = {
  reviews: 'Reviews',
  lesson: 'Learn',
  speed: 'Speed',
  game: 'Game',
  video: 'Video',
  bonus: 'Bonus',
}

/** "Continue: <title>", the button's accessible name (it starts with the visible label, WCAG 2.5.3). */
export const continueName = (step: SessionStep) =>
  `Continue: ${step.title}, ${step.detail.charAt(0).toLowerCase()}${step.detail.slice(1)}`

/** The day's count as text, with no noun: "3 of 8 today". */
export const countText = (plan: Pick<SessionPlan, 'done' | 'target'>) => `${plan.done} of ${plan.target} today`

/** What's left, e.g. "5 to go" or "Done for today". */
export function statusText(plan: Pick<SessionPlan, 'done' | 'target' | 'reached'>): string {
  if (plan.reached) return 'Done for today. Keep going if you like.'
  return `${plan.target - plan.done} to go`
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

  const share = plan.target > 0 ? Math.min(1, plan.done / plan.target) : 1
  const meter = el('div', undefined, 'session-ring')
  // The figures are in the text beside it; the ring is decoration.
  meter.setAttribute('aria-hidden', 'true')
  const pct = `${Math.round(share * 100)}%`
  meter.style.background = `conic-gradient(var(--wine) 0 ${pct}, var(--track) ${pct} 100%)`
  const figure = el('div', undefined, 'session-ring-inner')
  figure.append(el('b', `${plan.done} of ${plan.target}`))
  meter.append(figure)

  const minutes = el('p', countText(plan), 'session-minutes')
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
      el('span', step.detail, 'session-step-detail'),
    )
    list.append(li)
  }
  section.append(listTitle, list)
  return section
}

export interface SessionNextOptions {
  /** A quiet second action, e.g. "Play again" or "Review more". */
  again?: { label: string; onClick: () => void }
  /** Where Continue goes when the session has nothing next; defaults to Today. */
  fallback?: { href: string; label: string }
  /** Goes back to Today first, to see the day's progress (#253); the next step is a quiet link. */
  todayFirst?: boolean
}

/**
 * What an activity's end screen offers (the lesson checkpoint, the reviews summary, a
 * finished drill or game): one Continue to the session's next step (or, after a lesson, back to
 * Today with a link to that step), a line naming that step,
 * and at most one quiet second action. The day's count is in the header and on Today, so it
 * isn't repeated here.
 */
export function sessionNext(doc: Document, plan: Pick<SessionPlan, 'steps'> | null, { again, fallback = { href: '#/', label: 'Back to Today' }, todayFirst = false }: SessionNextOptions = {}): HTMLElement {
  const nav = doc.createElement('nav')
  nav.className = 'session-end-actions'
  nav.setAttribute('aria-label', 'What next')
  const next = plan?.steps[0]
  const go = doc.createElement('a')
  go.className = 'session-continue'
  if (next && todayFirst) {
    go.textContent = 'Back to Today'
    go.href = '#/'
  } else if (next) {
    go.textContent = 'Continue'
    go.href = next.href
    go.dataset.kind = next.kind
    go.setAttribute('aria-label', continueName(next))
  } else {
    go.textContent = fallback.label
    go.href = fallback.href
  }
  nav.append(go)
  if (next && todayFirst) {
    const on = doc.createElement('a')
    on.className = 'session-end-again'
    on.textContent = `Next: ${next.title}`
    on.href = next.href
    on.setAttribute('aria-label', `Next: ${next.title}, ${next.detail.charAt(0).toLowerCase()}${next.detail.slice(1)}`)
    nav.append(on)
  } else if (next) {
    const line = doc.createElement('p')
    line.className = 'session-end-next'
    line.textContent = `Next: ${next.title}`
    nav.append(line)
  }
  if (again) {
    const b = doc.createElement('button')
    b.type = 'button'
    b.className = 'session-end-again'
    b.textContent = again.label
    b.addEventListener('click', again.onClick)
    nav.append(b)
  }
  return nav
}
