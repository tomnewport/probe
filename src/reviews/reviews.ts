/**
 * The Reviews screen (`#/reviews`, started from Today's Reviews card): a review session of the
 * cards due, then how many were reviewed and where today's goal stands, with a link back to
 * Today. Everything comes from the precached content bundle and IndexedDB, so it works offline.
 */
import type { Cast } from '../content/cast'
import type { ContentBundle } from '../content/schema'
import type { LearnerRepository } from '../learner/repository'
import { dueCount } from '../learner/scheduler'
import { createPromptPlayer, type PlayPrompt, type Recorder } from '../learn/conversation'
import { setLessonActive } from '../shell/lesson'
import type { ScreenId } from '../shell/routes'
import { goalLabel, listeningAnswers, readDailyMinutes } from '../today/goals'
import { goalAction, goalActionView } from '../today/next-action'
import { endOfDay, planToday, startOfDay } from '../today/plan'
import { startReviewSession, type ReviewRepository, type ReviewSession } from './session'
import { createGrammarChecker } from '../learn/grammar-check'

export type ReviewsScreenRepository = ReviewRepository &
  Pick<LearnerRepository, 'listProgress' | 'listAttempts' | 'getSetting'>

export interface ReviewsOptions {
  /** The element inside the Reviews screen, below its `h1`. */
  root: HTMLElement
  content: Promise<ContentBundle>
  repo: Promise<ReviewsScreenRepository>
  /** App base URL; with it, conversation prompts play the bundle's clips. */
  base?: string
  /** Plays a conversation prompt; defaults to the clips (with `base`) or speech synthesis. */
  playPrompt?: PlayPrompt
  /** Records spoken conversation replies, where the browser can. */
  recorder?: Recorder
  /** Speaker names for conversation prompts. */
  cast?: Promise<Cast | undefined>
  /** Most cards in one session (default `REVIEW_SESSION_CAP`). */
  cap?: number
  /** Epoch ms clock (tests pass a fixed one). */
  now?: () => number
}

export interface Reviews {
  /** Call whenever the shell shows a screen; returns once the session (or summary) is on screen. */
  onScreen(screen: ScreenId): Promise<void>
}

const SCREEN: ScreenId = 'reviews'
export const reviewsHash = `#/${SCREEN}`
/** Today's hash: the start screen, as the tab bar links to it. */
const todayHash = '#/'
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * Mounts the Reviews screen. Each time it is shown it starts a session of the cards due now
 * (at most the cap, most overdue first). Leaving the screen ends the session; every answer
 * given is already saved.
 */
export function mountReviews({ root, content, repo, base, playPrompt, recorder, cast, cap, now = Date.now }: ReviewsOptions): Reviews {
  const doc = root.ownerDocument
  let token = 0
  let session: ReviewSession | null = null
  let prompts: PlayPrompt | undefined

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }
  const todayLink = () => {
    const a = el('a', 'Back to Today', 'today-action')
    a.href = todayHash
    return a
  }
  const endSession = () => {
    session?.dispose()
    session = null
    prompts?.stop?.()
    // A conversation reply may be recording: release the microphone, as the lesson player does.
    void recorder?.stop().catch(() => undefined)
    setLessonActive(false)
  }

  /** How many were reviewed, today's goal with its "Clear due reviews" line, and the way back. */
  async function summaryView(reviewed: number, bundle: ContentBundle, learner: ReviewsScreenRepository, mine: number) {
    const at = now()
    const [progress, due, attempts, dailyMinutes] = await Promise.all([
      learner.listProgress(),
      dueCount(learner, at),
      learner.listAttempts({ from: startOfDay(at), to: endOfDay(at) }),
      readDailyMinutes(learner),
    ])
    if (mine !== token) return
    const plan = planToday(bundle, progress, due, at, { dailyMinutes, listeningAnswersToday: listeningAnswers(attempts) })
    const { goal } = plan

    const h2 = el('h2', 'Reviews complete')
    h2.tabIndex = -1
    const count = el('p', `You reviewed ${plural(reviewed, 'card', 'cards')}.`, 'reviews-count')

    const goalSection = el('section', undefined, 'checkpoint-goal')
    const goalTitle = el('h3', 'Today’s goal')
    goalTitle.id = 'reviews-goal-title'
    goalSection.setAttribute('aria-labelledby', goalTitle.id)
    const parts = el('ul', undefined, 'today-goal-parts')
    const part = (label: string, done: boolean) => {
      const li = el('li', undefined, done ? 'today-done' : undefined)
      li.append(el('span', label), ' ', el('span', done ? 'Done' : 'Not yet', 'today-part-status'))
      parts.append(li)
    }
    part(goalLabel(goal.main), goal.mainDone >= goal.main.target)
    part('Clear due reviews', goal.reviewsCleared)
    goalSection.append(
      goalTitle,
      el('p', goal.done === goal.total ? 'Goal reached' : `${goal.done} of ${goal.total} done`, 'checkpoint-goal-summary'),
      parts,
    )
    // #175: the goal's next part, when it isn't more reviews ("Review more" below covers those).
    const action = goalAction(plan)
    if (action && action.kind !== 'reviews') goalSection.append(goalActionView(doc, action, 'checkpoint-goal-next'))

    const next = el('nav', undefined, 'speed-drill-next')
    next.setAttribute('aria-label', 'After the reviews')
    const children: Node[] = [h2, count, goalSection]
    if (due > 0) {
      children.push(el('p', `${plural(due, 'more review', 'more reviews')} due.`, 'reviews-more'))
      const more = el('button', 'Review more', 'minigame-again')
      more.type = 'button'
      more.addEventListener('click', () => void render(true))
      next.append(more)
    }
    next.append(todayLink())
    children.push(next)
    root.replaceChildren(...children)
    h2.focus()
  }

  async function render(focus: boolean): Promise<void> {
    const mine = ++token
    endSession()
    try {
      const [bundle, learner] = await Promise.all([content, repo])
      if (mine !== token) return
      prompts = playPrompt ?? (base !== undefined ? createPromptPlayer({ clips: bundle.audio, base }) : undefined)
      const speakers = await cast?.catch(() => undefined)
      if (mine !== token) return
      const intro = el('p', undefined, 'reviews-intro')
      const board = el('div', undefined, 'reviews-session')
      // On screen before the first card renders, so the card's field can take focus.
      root.replaceChildren(intro, board)
      const started = await startReviewSession({
        root: board,
        content: bundle,
        repo: learner,
        conversation: { cast: speakers, playPrompt: prompts, recorder, checkGrammar: createGrammarChecker({ vocab: bundle.vocab }) },
        cap,
        now,
        onComplete: ({ reviewed }) => {
          if (mine !== token) return
          session = null
          setLessonActive(false)
          void summaryView(reviewed, bundle, learner, mine).catch(() => {
            if (mine === token) root.replaceChildren(el('p', `You reviewed ${plural(reviewed, 'card', 'cards')}.`), todayLink())
          })
        },
      })
      if (mine !== token) {
        started.dispose()
        return
      }
      if (started.cards.length === 0) {
        root.replaceChildren(el('p', 'No reviews due.'), todayLink())
        return
      }
      session = started
      setLessonActive(true)
      intro.textContent = `${plural(started.cards.length, 'card', 'cards')} to review.`
      // The first card takes focus as it renders; on arrival, the screen's heading comes first.
      if (focus) root.closest('section')?.querySelector<HTMLElement>('h1')?.focus()
    } catch {
      if (mine !== token) return
      root.replaceChildren(el('p', 'Reviews are unavailable right now.'), todayLink())
    }
  }

  let started = false
  return {
    onScreen(screen) {
      const initial = !started
      started = true
      if (screen === SCREEN) return render(!initial)
      // Leaving the screen ends the session; every answer given is already saved.
      token++
      if (session) endSession()
      return Promise.resolve()
    },
  }
}
