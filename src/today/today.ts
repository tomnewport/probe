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
import { cardFront, handle, type CardKind } from './fronts'
import { postAvatar, postMedia, type PostCastMember, type PostFigure } from './post'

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
  /** The cast (`content/cast.json`), for the characters fronting each card; without it, their initials. */
  cast?: Promise<readonly PostCastMember[] | undefined>
  /** App base URL for the character images; without it no images are shown. */
  base?: string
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
 * The Today screen (#160): a compact strip with progress on today's rotating goal (sized to the
 * daily minutes setting, with tomorrow's goal underneath), then a feed of post-style cards (the
 * WAI-ARIA feed pattern): the next Learn lesson, the reviews due, a Speed drill, a bonus game once
 * the goal is reached, and last the 5-day plan (see `./days.ts`). Each card is fronted by a cast
 * character (see `./fronts.ts`): a header with their avatar, handle and the card's context, a
 * square picture, a caption, and the card's action. A card whose part of the goal is done says
 * "Done" in its header.
 *
 * The Learn card starts (or continues) its lesson in one tap, through the
 * Syllabus lesson route, and the Speed card plays the day's drill (picked at
 * random, the same one all day) in one tap. When reviews are due, the Reviews card
 * starts a review session (`#/reviews`) in one tap. The bonus game is picked at random
 * too, the same one all day.
 * Everything comes from the precached content bundle and IndexedDB, so
 * the screen works offline (a character picture that isn't cached falls back to the avatar,
 * see `./post.ts`). It re-renders each time it is shown, and when the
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
  cast = Promise.resolve(undefined),
  base,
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
  // The cast as last loaded; set at the start of each render.
  let members: readonly PostCastMember[] = []
  const member = (characterId: string) => members.find((c) => c.characterId === characterId)

  interface Post {
    kind: CardKind
    title: string
    /** Text after the title in the header's context line, e.g. the track: "Learn · Ankommen". */
    context?: string
    /** Fronted by the track's cast, for a Learn card. */
    track?: Parameters<typeof cardFront>[1]
    /** Figures for the media square; by default the fronting character in their pose. Null for none. */
    media?: PostFigure[] | null
    /** This card's part of today's goal is done. */
    done?: boolean
    caption: Node[]
    actions?: Node[]
  }

  /**
   * A post card: an `article` in the feed, labelled by its title. Inside it, a region with the
   * same name holds the header (avatar, handle, title and context, Done badge), the media square,
   * the caption and the action row, so the card is a landmark as before as well as a feed item.
   */
  const post = ({ kind, title, context, track, media, done, caption, actions = [] }: Post) => {
    const front = cardFront(kind, track)
    const titleId = `today-${kind}-title`
    const article = el('article', undefined, `today-post today-post-${kind}`)
    article.tabIndex = 0
    article.setAttribute('aria-labelledby', titleId)
    const body = el('section', undefined, 'today-post-body')
    body.setAttribute('aria-labelledby', titleId)

    const header = el('header', undefined, 'today-post-header')
    const who = el('div', undefined, 'today-post-who')
    const h2 = el('h2', title)
    h2.id = titleId
    const line = el('div', undefined, 'today-post-context')
    line.append(h2)
    if (context) line.append(el('span', ` · ${context}`))
    who.append(el('p', handle(front.characterId), 'today-post-handle'), line)
    header.append(postAvatar(doc, { characterId: front.characterId, member: member(front.characterId) }, base), who)
    if (done) header.append(el('span', 'Done', 'today-badge'))
    body.append(header)

    const figures = media === undefined ? [{ ...front, member: member(front.characterId) }] : media
    if (figures) body.append(postMedia(doc, figures, base))
    const captionEl = el('div', undefined, 'today-post-caption')
    captionEl.append(...caption)
    body.append(captionEl)
    if (actions.length) {
      const row = el('div', undefined, 'today-post-actions')
      row.append(...actions)
      body.append(row)
    }
    article.append(body)
    return article
  }

  /** The feed: Page Down and Page Up move focus to the next and previous card (WAI-ARIA feed pattern). */
  const feed = (articles: HTMLElement[]) => {
    const list = el('div', undefined, 'today-feed')
    list.setAttribute('role', 'feed')
    list.setAttribute('aria-label', 'Today’s practice')
    articles.forEach((a, i) => {
      a.setAttribute('aria-posinset', String(i + 1))
      a.setAttribute('aria-setsize', String(articles.length))
    })
    list.append(...articles)
    list.addEventListener('keydown', (e) => {
      if (e.key !== 'PageDown' && e.key !== 'PageUp') return
      const at = (e.target as Element).closest?.('article')
      const i = articles.indexOf(at as HTMLElement)
      if (i < 0) return
      const next = articles[e.key === 'PageDown' ? i + 1 : i - 1]
      e.preventDefault()
      next?.focus()
    })
    return list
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
    // A compact strip above the feed, not a post card.
    const strip = el('section', undefined, 'today-goal')
    const h2 = el('h2', 'Today’s goal')
    h2.id = 'today-goal-title'
    strip.setAttribute('aria-labelledby', h2.id)
    strip.append(h2, summary, progress, list, tomorrow)
    return strip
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
    return post({ kind: 'days', title: '5-day plan', media: null, caption: [list] })
  }

  const learnView = ({ nextLesson, goal }: TodayPlan) => {
    const done = goal.main.kind !== 'listening' && goal.mainDone >= goal.main.target
    if (!nextLesson) {
      return post({ kind: 'learn', title: 'Learn', done, caption: [el('p', 'You’ve done every lesson in the course.', 'today-item-title')] })
    }
    const { track, lesson, status } = nextLesson
    const action = el('a', undefined, 'today-action')
    action.href = routeHash(lesson.id)
    // The name starts with the visible label, then adds the lesson (WCAG 2.5.3).
    // aria-label rather than a visually-hidden span: Chromium puts a space around
    // an absolutely positioned span, naming the link "Start : …".
    action.textContent = actionLabel[status]
    action.setAttribute('aria-label', `${actionLabel[status]}: ${lesson.title}`)
    // The lesson's scene (#145), where it has one: its characters in their poses.
    const media = lesson.scene?.characters.map(({ characterId, pose }) => ({ characterId, pose, member: member(characterId) }))
    return post({
      kind: 'learn',
      title: 'Learn',
      context: track.title,
      track,
      media,
      done,
      caption: [el('p', lesson.title, 'today-item-title'), el('p', `${track.title} · ${typeLabel[lesson.type]}`, 'today-item-detail')],
      actions: [action],
    })
  }

  const speedView = (bundle: Partial<DrillContent>, plan: TodayPlan, at: number) => {
    const day = startOfDay(at)
    if (drillPick?.day !== day) {
      const playable = drills.filter((d) => d.available(bundle))
      drillPick = { day, drill: pickRandomGame(playable, random ?? seededRandom(dateSeed(at) ^ DRILL_SEED)) }
    }
    const { goal } = plan
    const done = goal.main.kind === 'listening' && goal.mainDone >= goal.main.target
    const more = el('a', 'All drills', 'today-action today-action-secondary')
    more.href = speedHash
    more.setAttribute('aria-label', 'All drills: every drill and bonus game')
    const { drill } = drillPick
    if (!drill) return post({ kind: 'speed', title: 'Speed drill', done, caption: [el('p', 'No drills yet.', 'today-item-title')], actions: [more] })
    const play = el('a', 'Play', 'today-action')
    play.href = drillHash(drill.id)
    play.setAttribute('aria-label', `Play: ${drill.title}`)
    return post({
      kind: 'speed',
      title: 'Speed drill',
      done,
      caption: [el('p', drill.title, 'today-item-title'), el('p', drill.description, 'today-item-detail')],
      actions: [play, more],
    })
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
    return post({
      kind: 'bonus',
      title: 'Bonus game',
      caption: [el('p', game.title, 'today-item-title'), el('p', game.description, 'today-item-detail')],
      actions: [play],
    })
  }

  const reviewsView = ({ reviewsDue, goal }: TodayPlan) => {
    const done = goal.reviewsCleared
    if (reviewsDue === 0) return post({ kind: 'reviews', title: 'Reviews', done, caption: [el('p', 'No reviews due.', 'today-item-title')] })
    const start = el('a', 'Start', 'today-action')
    start.href = reviewsHash
    start.setAttribute('aria-label', `Start: ${plural(reviewsDue, 'review', 'reviews')}`)
    const detail =
      reviewsDue > REVIEW_SESSION_CAP
        ? [el('p', `A session asks the ${REVIEW_SESSION_CAP} most overdue.`, 'today-item-detail')]
        : []
    return post({
      kind: 'reviews',
      title: 'Reviews',
      done,
      caption: [el('p', `${plural(reviewsDue, 'review', 'reviews')} due`, 'today-item-title'), ...detail],
      actions: [start],
    })
  }

  async function render(): Promise<void> {
    const mine = ++token
    try {
      const at = now()
      const [bundle, learner, people] = await Promise.all([content, repo, cast.catch(() => undefined)])
      const [progress, due, attempts, dailyMinutes] = await Promise.all([
        learner.listProgress(),
        dueCount(learner, at),
        // Today's, for the goal, and the days before it, for the 5-day plan's retros.
        learner.listAttempts({ from: addDays(at, -RETRO_DAYS), to: endOfDay(at) }),
        readDailyMinutes(learner),
      ])
      if (mine !== token) return
      members = people ?? []
      const todays = attempts.filter((a) => a.at >= startOfDay(at))
      const plan = planToday(bundle, progress, due, at, { dailyMinutes, listeningAnswersToday: listeningAnswers(todays) })
      const days = planDays(bundle, progress, attempts, plan.goal, dailyMinutes, at)
      const bonusCard = bonusView(plan, at)
      root.replaceChildren(
        goalView(plan),
        feed([learnView(plan), reviewsView(plan), speedView(bundle, plan, at), ...(bonusCard ? [bonusCard] : []), daysView(days)]),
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
