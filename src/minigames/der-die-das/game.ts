/**
 * Der-Die-Das-Garderobe: nouns from the learner's current tracks come one at a time, and
 * the learner swipes each into the der, die or das room (or taps the room) before its time
 * runs out. Each noun gets less time than the one before. A wrong room or running out of
 * time shows the noun with its article and adds it to the learner's reviews.
 */
import { addToReview, type DeckRepository } from '../../phrasebook/deck'
import { germanForm } from '../../learn/german-form'
import type { Minigame, MinigameContext, MinigameRepository, MinigameSession } from '../minigame'
import { ARTICLES, pickRoundNouns, timeLimit, type Article, type Noun } from './nouns'
import { setLessonProgress } from '../../shell/lesson'

/** Never change once published: it is the route `#/speed/der-die-das`. */
export const DER_DIE_DAS_ID = 'der-die-das'

/** Points for a noun sorted in time: this plus one per full second left. */
export const SORT_POINTS = 10
/** How often the countdown is updated. */
export const TICK_MS = 100
/** How long a right answer is shown before the next noun. */
export const CORRECT_PAUSE_MS = 700
/** How far (px) the card must be dragged to count as a swipe into a room. */
export const SWIPE_PX = 40

export interface DerDieDasOptions {
  /** The clock in ms; tests use fake timers. */
  now?: () => number
}

export function createDerDieDas(options: DerDieDasOptions = {}): Minigame {
  return {
    id: DER_DIE_DAS_ID,
    title: 'Der-Die-Das-Garderobe',
    description: 'Swipe each noun into its der, die or das room before time runs out. It gets faster.',
    start: (ctx) => startRound(ctx, options),
  }
}

/** The game, as registered. */
export const derDieDas = createDerDieDas()

/**
 * The room a drag goes to: sideways is der (left) or das (right), down is die (the middle
 * room, below the card). Shorter drags, and mostly upward drags
 * (even with some sideways drift), go nowhere.
 */
export function swipeRoom(dx: number, dy: number): Article | null {
  if (Math.max(Math.abs(dx), dy) < SWIPE_PX) return null
  if (-dy > Math.abs(dx)) return null
  if (dy > Math.abs(dx)) return 'die'
  return dx < 0 ? 'der' : 'das'
}

const deckOf = (repo: MinigameRepository | undefined): DeckRepository | undefined =>
  repo?.getReview && repo.putReview && repo.listReviews ? (repo as DeckRepository) : undefined

function startRound(ctx: MinigameContext, options: DerDieDasOptions): MinigameSession {
  const doc = ctx.root.ownerDocument
  const now = options.now ?? (() => Date.now())
  let stopped = false
  let interval: ReturnType<typeof setInterval> | undefined
  let timeout: ReturnType<typeof setTimeout> | undefined
  const clearTimers = () => {
    // The countdown has stopped: the host character stops showing time running out (#117).
    ctx.timer?.(null)
    if (interval !== undefined) clearInterval(interval)
    if (timeout !== undefined) clearTimeout(timeout)
    interval = timeout = undefined
  }

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const node = doc.createElement(tag)
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }

  const count = el('p', 'garderobe-count activity-progress')
  const stage = el('div', 'garderobe-stage')
  const card = el('div', 'garderobe-card')
  const word = el('span', 'garderobe-word')
  word.lang = 'de'
  card.append(word)
  stage.append(card)
  const timer = el('p', 'garderobe-timer')
  timer.setAttribute('role', 'timer')
  const rooms = el('div', 'garderobe-rooms')
  rooms.setAttribute('role', 'group')
  rooms.setAttribute('aria-label', 'Rooms')
  const roomButtons = new Map<Article, HTMLButtonElement>()
  for (const article of ARTICLES) {
    const b = el('button', 'garderobe-room', article)
    b.type = 'button'
    b.lang = 'de'
    b.dataset.article = article
    b.addEventListener('click', () => answer(article))
    roomButtons.set(article, b)
    rooms.append(b)
  }
  const status = el('p', 'garderobe-status')
  status.setAttribute('role', 'status')
  const actions = el('div', 'garderobe-actions')
  for (const b of roomButtons.values()) b.setAttribute('aria-disabled', 'true')
  status.textContent = 'Getting your nouns…'
  ctx.root.replaceChildren(count, stage, timer, rooms, status, actions)

  let nouns: Noun[] = []
  let deck: DeckRepository | undefined
  let index = -1
  let current: Noun | undefined
  let started = 0
  let limit = 0
  let over = true

  const setRoomsDisabled = (disabled: boolean) => {
    for (const b of roomButtons.values()) {
      if (disabled) b.setAttribute('aria-disabled', 'true')
      else b.removeAttribute('aria-disabled')
    }
  }
  const resetCard = () => {
    card.style.removeProperty('--dx')
    card.style.removeProperty('--dy')
    delete card.dataset.dragging
    for (const b of roomButtons.values()) delete b.dataset.target
  }

  const next = () => {
    clearTimers()
    index++
    if (index >= nouns.length) {
      ctx.end()
      return
    }
    current = nouns[index]
    limit = timeLimit(index)
    started = now()
    over = false
    count.textContent = `Noun ${index + 1} of ${nouns.length}`
    setLessonProgress({ done: index, total: nouns.length })
    word.textContent = current.de
    delete card.dataset.outcome
    for (const b of roomButtons.values()) {
      delete b.dataset.answer
      delete b.dataset.wrong
    }
    resetCard()
    setRoomsDisabled(false)
    actions.replaceChildren()
    status.textContent = `${current.de}: der, die or das?`
    stage.dataset.limitMs = String(limit)
    const tick = () => {
      const elapsed = now() - started
      const left = Math.max(0, limit - elapsed)
      stage.style.setProperty('--left', String(left / limit))
      timer.textContent = `${Math.ceil(left / 1000)} s`
      ctx.timer?.(over ? null : Math.min(1, elapsed / limit))
      if (elapsed >= limit && !over) miss(null)
    }
    tick()
    interval = setInterval(tick, TICK_MS)
  }

  const answer = (article: Article) => {
    if (over || stopped || !current) return
    if (article !== current.article) {
      miss(article)
      return
    }
    over = true
    clearTimers()
    setRoomsDisabled(true)
    resetCard()
    const left = Math.max(0, limit - (now() - started))
    const points = SORT_POINTS + Math.floor(left / 1000)
    ctx.addScore(points)
    card.dataset.outcome = 'correct'
    timer.textContent = ''
    roomButtons.get(article)!.dataset.answer = 'true'
    status.textContent = `Richtig: ${germanForm(current)}. +${points}`
    timeout = setTimeout(() => {
      timeout = undefined
      if (!stopped) next()
    }, CORRECT_PAUSE_MS)
  }

  /** A wrong room (`article`) or the time ran out (null): show the article, add the noun to review. */
  const miss = (article: Article | null) => {
    if (!current) return
    const noun = current
    over = true
    clearTimers()
    setRoomsDisabled(true)
    resetCard()
    card.dataset.outcome = 'missed'
    timer.textContent = ''
    roomButtons.get(noun.article)!.dataset.answer = 'true'
    if (article) roomButtons.get(article)!.dataset.wrong = 'true'
    const said = `${article ? `Not ${article}.` : 'Too late.'} It’s ${germanForm(noun)}.`
    status.textContent = said
    const cont = el('button', 'garderobe-continue', 'Continue')
    cont.type = 'button'
    cont.addEventListener('click', () => {
      next()
      roomButtons.get('der')?.focus()
    })
    actions.replaceChildren(cont)
    cont.focus()
    if (deck) {
      void addToReview(deck, noun.id, now()).then(
        (added) => {
          if (stopped || current !== noun) return
          status.textContent = `${said} ${added.length ? 'Added to your reviews.' : 'It’s already in your reviews.'}`
        },
        () => {},
      )
    }
  }

  // Swiping: drag the card sideways (der, das) or down (die). The card follows the finger and
  // the room it would go to is marked; letting go there sorts it.
  let drag: { id: number; x: number; y: number } | null = null
  const target = (e: PointerEvent) => (drag ? swipeRoom(e.clientX - drag.x, e.clientY - drag.y) : null)
  card.addEventListener('pointerdown', (e) => {
    if (over || stopped) return
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
    card.dataset.dragging = 'true'
    card.setPointerCapture?.(e.pointerId)
  })
  card.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return
    card.style.setProperty('--dx', `${e.clientX - drag.x}px`)
    card.style.setProperty('--dy', `${e.clientY - drag.y}px`)
    const room = target(e)
    for (const [article, b] of roomButtons) {
      if (article === room) b.dataset.target = 'true'
      else delete b.dataset.target
    }
  })
  const release = (e: PointerEvent, sort: boolean) => {
    if (!drag || e.pointerId !== drag.id) return
    const room = sort ? target(e) : null
    drag = null
    resetCard()
    if (room) answer(room)
  }
  card.addEventListener('pointerup', (e) => release(e, true))
  card.addEventListener('pointercancel', (e) => release(e, false))

  const load = async () => {
    const repo = ctx.repo ? await ctx.repo.catch(() => undefined) : undefined
    const progress = repo?.listProgress ? await repo.listProgress().catch(() => []) : []
    if (stopped) return
    deck = deckOf(repo)
    nouns = pickRoundNouns(ctx.content, progress, ctx.random)
    if (nouns.length === 0) {
      status.textContent = 'There are no nouns to sort yet.'
      ctx.end()
      return
    }
    next()
  }
  void load()

  return {
    stop() {
      stopped = true
      clearTimers()
    },
  }
}
