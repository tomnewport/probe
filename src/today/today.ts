import type { LearnerRepository } from '../learner/repository'
import type { DrillContent } from '../speed/drills'
import type { ScreenId } from '../shell/routes'
import type { SyllabusContent } from '../syllabus/syllabus'
import { loadTodayPlan } from './plan'
import { sessionView } from './session-view'

export type TodayRepository = Pick<LearnerRepository, 'listProgress' | 'listDueReviews' | 'listAttempts' | 'getSetting'>

export interface TodayOptions {
  /** The element inside the Today screen, below its `h1`, that the session renders into. */
  root: HTMLElement
  /** The content bundle: the syllabus, plus what the Speed drills are built from. */
  content: Promise<SyllabusContent & Partial<DrillContent>>
  repo: Promise<TodayRepository>
  /** The clock, in epoch ms (tests pass a fixed one). */
  now?: () => number
}

export interface Today {
  /** Call whenever the shell shows a screen; returns when Today has re-rendered. */
  onScreen(screen: ScreenId): Promise<void>
}

const SCREEN: ScreenId = 'today'

/**
 * The Today screen (Proposal A, "One button"): today's minutes against the daily minutes
 * setting, one Continue button that plays the next step of the session (see `./session.ts`),
 * and the next few steps, so the learner can see what Continue will play.
 *
 * Everything comes from the precached content bundle and IndexedDB, so the screen works
 * offline. It re-renders each time it is shown, and when the app comes back to the
 * foreground while Today is showing (an installed PWA is usually resumed, not reopened), so
 * the session follows the learner's progress and the date.
 */
export function mountToday({ root, content, repo, now = Date.now }: TodayOptions): Today {
  const doc = root.ownerDocument
  let token = 0
  let current: ScreenId | undefined

  async function render(): Promise<void> {
    const mine = ++token
    try {
      const at = now()
      const [bundle, learner] = await Promise.all([content, repo])
      const plan = await loadTodayPlan(bundle, learner, at)
      if (mine !== token) return
      root.replaceChildren(sessionView(doc, plan.session, { full: true, id: 'today-session' }))
    } catch {
      if (mine !== token) return
      const p = doc.createElement('p')
      p.textContent = 'Today’s practice is unavailable right now.'
      root.replaceChildren(p)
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
