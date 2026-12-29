import type { ContentBundle } from '../content/schema'
import type { LearnerRepository } from '../learner/repository'
import { nestedPath, type ScreenId } from '../shell/routes'
import { RETRO_DAYS, addDays, dayLabel, planDays, planText, retroText, type DayEntry } from './days'
import { readDailyMinutes } from './goals'
import { endOfDay } from './plan'
import { readSessionLog, speedStepsDone } from './session'

export interface CourseOptions {
  /** The element above the syllabus on the Course screen. */
  root: HTMLElement
  content: Promise<Pick<ContentBundle, 'tracks' | 'lessons'>>
  repo: Promise<Pick<LearnerRepository, 'listProgress' | 'listAttempts' | 'getSetting'>>
  now?: () => number
  win?: Pick<Window, 'location' | 'addEventListener'>
}

export interface Course {
  onScreen(screen: ScreenId): Promise<void>
}

/**
 * The Course tab's own parts (Proposal A), above the syllabus's track list: links to Progress
 * (module pictures and the speed chart) and to every drill and game, and the 5-day plan (#84),
 * which moved here from Today. Shown only on the Course tab's top level, not inside a track or
 * a lesson.
 */
export function mountCourse({ root, content, repo, now = Date.now, win = window }: CourseOptions): Course {
  const doc = root.ownerDocument
  let token = 0
  let showing = false
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }
  const link = (href: string, text: string, detail: string) => {
    const a = el('a', undefined, 'course-link')
    a.href = href
    a.append(el('span', text, 'course-link-title'), el('span', detail, 'course-link-detail'))
    return a
  }

  const daysList = (entries: readonly DayEntry[]) => {
    const list = el('ol', undefined, 'today-days')
    for (const entry of entries) {
      const li = el('li', undefined, `today-day today-day-${entry.kind}`)
      li.append(el('h3', dayLabel(entry)))
      if (entry.kind === 'retro') li.append(el('p', retroText(entry.done), 'today-day-done'))
      else {
        if (entry.done) li.append(el('p', `So far: ${retroText(entry.done)}`, 'today-day-done'))
        li.append(el('p', planText(entry)))
      }
      list.append(li)
    }
    return list
  }

  async function render(): Promise<void> {
    const mine = ++token
    const topLevel = nestedPath(win.location.hash).length === 0
    root.hidden = !topLevel
    if (!topLevel) return
    const links = el('nav', undefined, 'course-links')
    links.setAttribute('aria-label', 'More in Course')
    links.append(link('#/progress', 'Progress', 'Pictures and speed'), link('#/speed', 'Drills and games', 'Play any of them'))
    const plan = el('details', undefined, 'course-week')
    plan.append(el('summary', '5-day plan'))
    root.replaceChildren(links, plan)
    try {
      const at = now()
      const [bundle, learner] = await Promise.all([content, repo])
      const [progress, attempts, minutes, log] = await Promise.all([
        learner.listProgress(),
        learner.listAttempts({ from: addDays(at, -RETRO_DAYS), to: endOfDay(at) }),
        readDailyMinutes(learner),
        readSessionLog(learner, at),
      ])
      if (mine !== token) return
      plan.append(daysList(planDays(bundle, progress, attempts, minutes, at, speedStepsDone(log, at))))
    } catch {
      if (mine === token) plan.append(el('p', 'The plan is unavailable right now.'))
    }
  }

  win.addEventListener('hashchange', () => {
    if (showing) void render()
  })

  return {
    onScreen(screen) {
      showing = screen === 'syllabus'
      if (showing) return render()
      token++
      return Promise.resolve()
    },
  }
}
