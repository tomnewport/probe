/**
 * The Reviews screen (`#/reviews`, a step of today's session): a review session of the
 * cards due, then how many were reviewed and today's session with its Continue button. Everything comes from the precached content bundle and IndexedDB, so it works offline.
 */
import { celebrate } from '../feedback/celebration'
import { playCue } from '../feedback/cues'
import type { Cast } from '../content/cast'
import type { ContentBundle } from '../content/schema'
import type { LearnerRepository } from '../learner/repository'
import { createPromptPlayer, type PlayPrompt, type Recorder } from '../learn/conversation'
import type { SpeechNotice } from '../learn/speaking-prompt'
import type { Transcriber } from '../learn/speech-recognition'
import { setLessonActive, setSessionHeading, typingIn } from '../shell/lesson'
import type { ScreenId } from '../shell/routes'
import { loadTodayPlan } from '../today/plan'
import { logSessionStep } from '../today/session'
import { sessionView } from '../today/session-view'
import { startReviewSession, type ReviewRepository, type ReviewSession } from './session'
import { createGrammarChecker } from '../learn/grammar-check'

export type ReviewsScreenRepository = ReviewRepository &
  Pick<LearnerRepository, 'listProgress' | 'listAttempts' | 'getSetting'> &
  Partial<Pick<LearnerRepository, 'setSetting'>>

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
  /** Turns spoken conversation replies into text to check, when online (`createSpeechTranscriber()`). */
  transcriber?: Transcriber
  /** The one-time privacy note before transcription (`loadSpeechNotice()`). */
  speechNotice?: SpeechNotice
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
export function mountReviews({ root, content, repo, base, playPrompt, recorder, transcriber, speechNotice, cast, cap, now = Date.now }: ReviewsOptions): Reviews {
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
    transcriber?.abort()
    setLessonActive(false)
  }

  /** How many were reviewed, then today's session with its Continue button. */
  async function summaryView(reviewed: number, bundle: ContentBundle, learner: ReviewsScreenRepository, mine: number) {
    const at = now()
    if (learner.setSetting) await logSessionStep({ getSetting: learner.getSetting.bind(learner), setSetting: learner.setSetting.bind(learner) }, 'reviews', at).catch(() => undefined)
    const plan = await loadTodayPlan(bundle, learner, at)
    if (mine !== token) return
    const due = plan.reviewsDue

    const h2 = el('h2', 'Reviews complete')
    h2.tabIndex = -1
    const count = el('p', `You reviewed ${plural(reviewed, 'card', 'cards')}.`, 'reviews-count')
    const goalSection = sessionView(doc, plan.session, { level: 3, id: 'reviews-session' })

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
    if (next.childElementCount) children.push(next)
    root.replaceChildren(...children)
    root.classList.add('reviews-done')
    celebrate(root)
    playCue('complete')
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
        conversation: { cast: speakers, playPrompt: prompts, recorder, transcriber, speechNotice, checkGrammar: createGrammarChecker({ vocab: bundle.vocab }) },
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
      setSessionHeading({ title: 'Reviews' })
      setLessonActive(true)
      intro.textContent = `${plural(started.cards.length, 'card', 'cards')} to review.`
      // The first card takes focus as it renders. On arrival the screen's heading comes first,
      // unless the card asks for typing: then the field keeps focus, so the keyboard is up and
      // the page doesn't jump when it opens (its label names the word being asked).
      if (focus && !typingIn(root)) root.closest('section')?.querySelector<HTMLElement>('h1')?.focus()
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
