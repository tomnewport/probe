import type { LearnerRepository } from '../learner/repository'
import { dueCount } from '../learner/scheduler'
import type { Minigame } from '../minigames/minigame'
import { MINIGAMES, pickRandomGame, seededRandom } from '../minigames/registry'
import { drillHash, gameHash, speedHash } from '../minigames/speed'
import { REVIEW_SESSION_CAP } from '../reviews/session'
import { reviewsHash } from '../reviews/reviews'
import { SPEED_DRILLS, type DrillContent, type SpeedDrill } from '../speed/drills'
import type { ScreenId } from '../shell/routes'
import { actionLabel, routeHash, typeLabel, type SyllabusContent } from '../syllabus/syllabus'
import { goalLabel, listeningAnswers, readDailyMinutes } from './goals'
import { RETRO_DAYS, addDays, dayLabel, planDays, planText, retroText, type DayEntry } from './days'
import { endOfDay, planToday, startOfDay, type TodayPlan } from './plan'

export type TodayRepository = Pick<LearnerRepository, 'listProgress' | 'listDueReviews' | 'listAttempts' | 'getSetting'>

export interface TodayOptions {
  /** The element inside the Today screen, below its `h1`, that the plan renders into. */
  root: HTMLElement
  /** The content bundle: the syllabus, plus what the Speed drills are built from. */
  content: Promise<SyllabusContent & Partial<DrillContent>>
  repo: Promise<TodayRepository>
  /** The clock, in epoch ms (tests pass a fixed one). */
  now?: () => number
  /** The minigames a bonus game is picked from. */
  games?: readonly Minigame[]
  /** The Speed drills the Speed card's drill is picked from. */
  drills?: readonly SpeedDrill[]
  /**
   * A random source in [0, 1), for picking the bonus game and the Speed drill. By
   * default each pick's source is seeded by the local date, so the picks are the
   * same all day, even after a reload or relaunch, with nothing stored.
   */
  random?: () => number
}

export interface Today {
  /** Call whenever the shell shows a screen; returns when Today has re-rendered. */
  onScreen(screen: ScreenId): Promise<void>
}

const SCREEN: ScreenId = 'today'
// The local date as a number, e.g. 20261130, to seed the day's bonus pick.
const dateSeed = (at: number) => {
  const d = new Date(at)
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate()
}
// A different seed for the day's Speed drill, so it doesn't follow the bonus game's pick.
const DRILL_SEED = 0x5eed
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * The Today screen: progress on today's rotating goal (sized to the daily
 * minutes setting, with tomorrow's goal underneath), then one card each for the next
 * Learn lesson, a Speed drill and the reviews due, and last the 5-day plan (see
 * `./days.ts`). Once the goal is reached, a bonus card offers a minigame picked at
 * random (the same one all day).
 *
 * The Learn card starts (or continues) its lesson in one tap, through the
 * Syllabus lesson route, and the Speed card plays the day's drill (picked at
 * random, the same one all day) in one tap. When reviews are due, the Reviews card
 * starts a review session (`#/reviews`) in one tap.
 * Everything comes from the precached content bundle and IndexedDB, so
 * the screen works offline. It re-renders each time it is shown, and when the
 * app comes back to the foreground while Today is showing (an installed PWA is
 * usually resumed, not reopened), so the plan follows the learner's progress
 * and the date.
 */
export function mountToday({
  root,
  content,
  repo,
  now = Date.now,
  games = MINIGAMES,
  drills = SPEED_DRILLS,
  random,
}: TodayOptions): Today {
  const doc = root.ownerDocument
  let token = 0
  let current: ScreenId | undefined
  // Today's bonus game, picked once a day so it doesn't change on every visit
  // (and, with the default date-seeded source, not on a reload either).
  let bonus: { day: number; game: Minigame | null } | null = null
  // Today's Speed drill, picked the same way.
  let drillPick: { day: number; drill: SpeedDrill | null } | null = null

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
    const part = (label: string, done: boolean, status = done ? 'Done' : 'Not yet') => {
      const li = el('li', undefined, done ? 'today-done' : undefined)
      li.append(el('span', label), ' ', el('span', status, 'today-part-status'))
      list.append(li)
    }
    const { main, mainDone } = goal
    const mainComplete = mainDone >= main.target
    part(goalLabel(main), mainComplete, mainComplete || main.target === 1 ? undefined : `${mainDone} of ${main.target}`)
    part('Clear due reviews', goal.reviewsCleared)
    const summary = el('p', goal.done === goal.total ? 'Goal reached' : `${goal.done} of ${goal.total} done`, 'today-goal-summary')
    const tomorrow = el('p', `Tomorrow: ${goalLabel(goal.tomorrow)}`, 'today-goal-tomorrow')
    return card('goal', 'Today’s goal', summary, progress, list, tomorrow)
  }

  // The 5-day plan (#84): retros of recent days practised, then today and the next four days.
  const daysView = (entries: readonly DayEntry[]) => {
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
    return card('days', '5-day plan', list)
  }

  const learnView = ({ nextLesson }: TodayPlan) => {
    if (!nextLesson) return card('learn', 'Learn', el('p', 'You’ve done every lesson in the course.'))
    const { track, lesson, status } = nextLesson
    const action = el('a', undefined, 'today-action')
    action.href = routeHash(lesson.id)
    // The name starts with the visible label, then adds the lesson (WCAG 2.5.3).
    // aria-label rather than a visually-hidden span: Chromium puts a space around
    // an absolutely positioned span, naming the link "Start : …".
    action.textContent = actionLabel[status]
    action.setAttribute('aria-label', `${actionLabel[status]}: ${lesson.title}`)
    return card(
      'learn',
      'Learn',
      el('p', lesson.title, 'today-item-title'),
      el('p', `${track.title} · ${typeLabel[lesson.type]}`, 'today-item-detail'),
      action,
    )
  }

  const speedView = (bundle: Partial<DrillContent>, at: number) => {
    const day = startOfDay(at)
    if (drillPick?.day !== day) {
      const playable = drills.filter((d) => d.available(bundle))
      drillPick = { day, drill: pickRandomGame(playable, random ?? seededRandom(dateSeed(at) ^ DRILL_SEED)) }
    }
    const more = el('a', 'All drills', 'today-action')
    more.href = speedHash
    more.setAttribute('aria-label', 'All drills: every drill and bonus game')
    const { drill } = drillPick
    if (!drill) return card('speed', 'Speed drill', el('p', 'No drills yet.'), more)
    const play = el('a', 'Play', 'today-action')
    play.href = drillHash(drill.id)
    play.setAttribute('aria-label', `Play: ${drill.title}`)
    return card(
      'speed',
      'Speed drill',
      el('p', drill.title, 'today-item-title'),
      el('p', drill.description, 'today-item-detail'),
      play,
      doc.createTextNode(' '),
      more,
    )
  }

  const bonusView = (plan: TodayPlan, at: number) => {
    if (plan.goal.done !== plan.goal.total) return null
    const day = startOfDay(at)
    if (bonus?.day !== day) bonus = { day, game: pickRandomGame(games, random ?? seededRandom(dateSeed(at))) }
    const { game } = bonus
    if (!game) return null
    const play = el('a', 'Play', 'today-action')
    play.href = gameHash(game.id)
    play.setAttribute('aria-label', `Play: ${game.title}`)
    return card(
      'bonus',
      'Bonus game',
      el('p', game.title, 'today-item-title'),
      el('p', game.description, 'today-item-detail'),
      play,
    )
  }

  const reviewsView = ({ reviewsDue }: TodayPlan) => {
    if (reviewsDue === 0) return card('reviews', 'Reviews', el('p', 'No reviews due.'))
    const start = el('a', 'Start', 'today-action')
    start.href = reviewsHash
    start.setAttribute('aria-label', `Start: ${plural(reviewsDue, 'review', 'reviews')}`)
    const detail =
      reviewsDue > REVIEW_SESSION_CAP
        ? [el('p', `A session asks the ${REVIEW_SESSION_CAP} most overdue.`, 'today-item-detail')]
        : []
    return card('reviews', 'Reviews', el('p', `${plural(reviewsDue, 'review', 'reviews')} due`, 'today-item-title'), ...detail, start)
  }

  async function render(): Promise<void> {
    const mine = ++token
    try {
      const at = now()
      const [bundle, learner] = await Promise.all([content, repo])
      const [progress, due, attempts, dailyMinutes] = await Promise.all([
        learner.listProgress(),
        dueCount(learner, at),
        // Today's, for the goal, and the days before it, for the 5-day plan's retros.
        learner.listAttempts({ from: addDays(at, -RETRO_DAYS), to: endOfDay(at) }),
        readDailyMinutes(learner),
      ])
      if (mine !== token) return
      const todays = attempts.filter((a) => a.at >= startOfDay(at))
      const plan = planToday(bundle, progress, due, at, { dailyMinutes, listeningAnswersToday: listeningAnswers(todays) })
      const days = planDays(bundle, progress, attempts, plan.goal, dailyMinutes, at)
      const bonusCard = bonusView(plan, at)
      root.replaceChildren(
        goalView(plan),
        ...(bonusCard ? [bonusCard] : []),
        learnView(plan),
        speedView(bundle, at),
        reviewsView(plan),
        daysView(days),
      )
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
