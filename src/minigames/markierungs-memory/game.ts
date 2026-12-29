/**
 * Markierungs-Memory: a memory game that pairs score markings with what a conductor says. Half
 * the cards hide a marking cut from a score, half a spoken German instruction. The learner turns
 * over one of each; a pair stays up. Instructions are heard, and written only once paired (or when
 * the learner asks for the words, or nothing can play them). It can be played without a limit or
 * against the clock, and ends on a list of every pair with its meaning.
 */
import { createAudioPlayer, type PlayAudio } from '../../learn/first-exposure'
import { keepInAudioCache } from '../../offline/audio-packs'
import { setLessonProgress } from '../../shell/lesson'
import { SPEAKER_ICON } from '../../speed/drill-review'
import type { Minigame, MinigameContext, MinigameSession } from '../minigame'
import { loadPairs, markingName, markingSvg, MIN_PAIRS, pickPairs, shuffle, type MarkingPair } from './pairs'

/** Never change once published: it is the route `#/speed/markierungs-memory`. */
export const MARKIERUNGS_MEMORY_ID = 'markierungs-memory'

/** The time to find every pair in the timed variant. */
export const TIME_LIMIT_MS = 90_000
/** Points for a pair, less one for each miss since the last pair, down to `MIN_PAIR_POINTS`. */
export const PAIR_POINTS = 10
export const MIN_PAIR_POINTS = 5
/** How long two cards that aren't a pair stay up, once the instruction has been heard. */
export const MISS_MS = 1_200
/** The longest they wait for the instruction: some browsers never report the end of speech. */
export const MAX_LISTEN_MS = 6_000
/** How long the last pair is shown before the round's list of pairs. */
export const LAST_PAIR_MS = 1_200
/** How often the countdown is updated. */
export const TICK_MS = 100

export interface MarkierungsMemoryOptions {
  /** App base URL (`import.meta.env.BASE_URL`), for the scores and audio clips. */
  base?: string
  fetchFn?: (url: string) => Promise<Response>
  /** Plays an instruction; defaults to the bundle's clips with the speech fallback. */
  playAudio?: PlayAudio
  /** The clock in ms; tests use fake timers. */
  now?: () => number
}

export function createMarkierungsMemory(options: MarkierungsMemoryOptions = {}): Minigame {
  return {
    id: MARKIERUNGS_MEMORY_ID,
    title: 'Markierungs-Memory',
    description: 'Pair each score marking with what the conductor says, with or without a time limit.',
    start: (ctx) => startRound(ctx, options),
  }
}

/** The game, as registered. */
export const markierungsMemory = createMarkierungsMemory({ base: import.meta.env.BASE_URL })

type Kind = 'marking' | 'phrase'

interface Card {
  pair: MarkingPair
  kind: Kind
  number: number
  button: HTMLButtonElement
  state: 'down' | 'up' | 'paired'
}

const KIND_NAME: Record<Kind, string> = { marking: 'marking', phrase: 'instruction' }

function startRound(ctx: MinigameContext, options: MarkierungsMemoryOptions): MinigameSession {
  const doc = ctx.root.ownerDocument
  const now = options.now ?? (() => Date.now())
  const base = options.base ?? ctx.base ?? '/'
  const player = options.playAudio
    ? undefined
    : createAudioPlayer({ clips: ctx.content.audio, base, onPlayed: (url) => void keepInAudioCache(url) })
  const playAudio = options.playAudio ?? player!
  let stopped = false
  let interval: ReturnType<typeof setInterval> | undefined
  let timeout: ReturnType<typeof setTimeout> | undefined

  const stopClock = () => {
    if (interval === undefined) return
    clearInterval(interval)
    interval = undefined
    // The host character stops showing time running out (#117).
    ctx.timer?.(null)
  }
  const cancelTimeout = () => {
    if (timeout !== undefined) clearTimeout(timeout)
    timeout = undefined
  }

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const node = doc.createElement(tag)
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }
  const button = (className: string, text: string, onClick: () => void) => {
    const node = el('button', className, text)
    node.type = 'button'
    node.addEventListener('click', onClick)
    return node
  }
  const german = (text: string, className?: string) => {
    const node = el('span', className, text)
    node.lang = 'de'
    return node
  }

  const play = ({ phrase }: MarkingPair): Promise<void> =>
    Promise.resolve(playAudio({ audioId: phrase.audioId, text: phrase.de })).catch(() => undefined)

  const load = async () => {
    ctx.root.replaceChildren(el('p', 'memory-loading', 'Getting the markings…'))
    const pairs = pickPairs(await loadPairs(ctx.content, base, options.fetchFn), ctx.random)
    if (stopped) return
    if (pairs.length < MIN_PAIRS) {
      const note = el('p', 'memory-error', 'The score markings couldn’t be loaded.')
      note.tabIndex = -1
      ctx.root.replaceChildren(note, button('memory-retry', 'Try again', () => void load()))
      note.focus()
      return
    }
    intro(pairs)
  }

  const intro = (pairs: MarkingPair[]) => {
    const help = el('div', 'memory-help')
    const actions = el('div', 'memory-actions')
    actions.append(
      button('minigame-play', 'No time limit', () => deal(pairs, false)),
      button('minigame-play', `Against the clock (${TIME_LIMIT_MS / 1000} s)`, () => deal(pairs, true)),
    )
    help.append(
      el('p', undefined, 'Turn over a marking from a score and an instruction from the conductor. If they mean the same, you keep the pair.'),
      el('p', undefined, 'You hear each instruction in German. Tap it again to hear it again.'),
      actions,
    )
    ctx.root.replaceChildren(help)
  }

  const deal = (pairs: MarkingPair[], timed: boolean) => {
    const count = el('p', 'memory-count activity-progress')
    const timer = el('p', 'memory-timer')
    timer.setAttribute('role', 'timer')
    timer.hidden = !timed
    // Without a clip or speech synthesis an instruction would be a silent blank card.
    let showWords: boolean = !options.playAudio && !globalThis.speechSynthesis && pairs.some((p) => !p.phrase.audioId)
    const words = button('memory-words', 'Show the words', () => {
      showWords = !showWords
      words.setAttribute('aria-pressed', String(showWords))
      for (const card of cards) if (card.kind === 'phrase' && card.state === 'up') draw(card)
    })
    words.setAttribute('aria-pressed', String(showWords))
    const bar = el('div', 'memory-bar')
    bar.append(count, timer, words)
    const status = el('p', 'memory-status')
    status.setAttribute('role', 'status')
    const grid = el('div', 'memory-grid')
    grid.setAttribute('role', 'group')
    grid.setAttribute('aria-label', 'Cards')

    let first: Card | undefined
    /** Two cards that aren't a pair, still up. */
    let missed: Card[] = []
    let misses = 0
    let found = 0
    let over = false

    const draw = (card: Card) => {
      const { button: b, kind, pair, number, state } = card
      b.dataset.state = state
      const face = el('span', 'memory-face')
      const name = `Card ${number}, ${KIND_NAME[kind]}`
      if (state === 'down') {
        const icon = el('span', 'memory-icon')
        icon.setAttribute('aria-hidden', 'true')
        if (kind === 'phrase') icon.innerHTML = SPEAKER_ICON
        else icon.textContent = 'f'
        face.append(icon, el('span', 'memory-kind', kind === 'marking' ? 'Marking' : 'Instruction'))
        b.setAttribute('aria-label', name)
      } else if (kind === 'marking') {
        const svg = markingSvg(doc, pair)
        face.append(svg ?? german(markingName(pair.marking)))
        b.setAttribute('aria-label', `${name}: ${markingName(pair.marking)}`)
      } else {
        const written = showWords || state === 'paired'
        const icon = el('span', 'memory-icon')
        icon.setAttribute('aria-hidden', 'true')
        icon.innerHTML = SPEAKER_ICON
        face.append(icon)
        if (written) face.append(german(pair.phrase.de, 'memory-phrase'))
        b.setAttribute('aria-label', `${name}${written ? `: ${pair.phrase.de}` : ', turned over'}. Tap to hear it again`)
      }
      if (state === 'paired') b.setAttribute('aria-label', `${b.getAttribute('aria-label')}, paired`)
      b.replaceChildren(face)
    }
    const setState = (card: Card, state: Card['state']) => {
      card.state = state
      draw(card)
    }

    const showCount = () => {
      count.textContent = `${found} of ${pairs.length} pairs`
      setLessonProgress({ done: found, total: pairs.length })
    }

    const hideMissed = () => {
      cancelTimeout()
      for (const card of missed) setState(card, 'down')
      missed = []
    }
    /** Turns a miss back over once the instruction has been heard and there was time to look. */
    const hideMissedAfter = (heard: Promise<void>) => {
      cancelTimeout()
      const mine = missed
      const hide = () => {
        if (!stopped && !over && missed === mine) hideMissed()
      }
      const listening = (timeout = setTimeout(hide, MAX_LISTEN_MS))
      void heard.then(() => {
        // The next card or the end of the round has taken over.
        if (timeout !== listening) return
        cancelTimeout()
        timeout = setTimeout(hide, MISS_MS)
      })
    }

    const finish = (timeUp: boolean) => {
      over = true
      stopClock()
      cancelTimeout()
      summary(pairs, found, timeUp)
    }

    const turn = (card: Card) => {
      if (over || stopped) return
      // A card of the last miss, tapped while it is still up, starts the next turn.
      if (missed.includes(card)) hideMissed()
      if (card.state !== 'down') {
        // Already up: an instruction plays again.
        if (card.kind === 'phrase') void play(card.pair)
        return
      }
      if (first?.kind === card.kind) {
        status.textContent = `Now turn over ${card.kind === 'marking' ? 'an instruction' : 'a marking'}.`
        return
      }
      hideMissed()
      setState(card, 'up')
      const heard = card.kind === 'phrase' ? play(card.pair) : Promise.resolve()
      if (!first) {
        first = card
        status.textContent = card.kind === 'marking' ? 'Which instruction says this?' : 'Which marking is that?'
        return
      }

      const other = first
      first = undefined
      if (other.pair !== card.pair) {
        misses++
        missed = [other, card]
        status.textContent = 'Not a pair.'
        hideMissedAfter(heard)
        return
      }
      const points = Math.max(MIN_PAIR_POINTS, PAIR_POINTS - misses)
      misses = 0
      found++
      ctx.addScore(points)
      setState(other, 'paired')
      setState(card, 'paired')
      showCount()
      const { phrase } = card.pair
      status.replaceChildren(german(`„${phrase.de}“`), ` ${phrase.en[0]}. +${points}`)
      if (found < pairs.length) return

      over = true
      if (timed) ctx.addScore(Math.floor(Math.max(0, TIME_LIMIT_MS - (now() - started)) / 1000))
      stopClock()
      const end = () => {
        cancelTimeout()
        if (!stopped) finish(false)
      }
      const listening = (timeout = setTimeout(end, MAX_LISTEN_MS))
      void heard.then(() => {
        if (timeout === listening) {
          cancelTimeout()
          timeout = setTimeout(end, LAST_PAIR_MS)
        }
      })
    }

    const cards = shuffle(
      pairs.flatMap((pair) => [{ pair, kind: 'marking' as const }, { pair, kind: 'phrase' as const }]),
      ctx.random,
    ).map(({ pair, kind }, i): Card => {
      const b = el('button', 'memory-card')
      b.type = 'button'
      b.dataset.kind = kind
      const card: Card = { pair, kind, number: i + 1, button: b, state: 'down' }
      b.addEventListener('click', () => turn(card))
      draw(card)
      return card
    })
    grid.append(...cards.map((c) => c.button))
    status.textContent = 'Turn over a marking and an instruction.'
    showCount()
    ctx.root.replaceChildren(bar, status, grid)
    cards[0].button.focus({ preventScroll: true })

    const started = now()
    if (!timed) return
    const tick = () => {
      const elapsed = now() - started
      timer.textContent = `${Math.max(0, Math.ceil((TIME_LIMIT_MS - elapsed) / 1000))} s`
      if (elapsed >= TIME_LIMIT_MS) {
        player?.stop()
        finish(true)
      } else ctx.timer?.(elapsed / TIME_LIMIT_MS)
    }
    interval = setInterval(tick, TICK_MS)
    tick()
  }

  /** Every pair with its meaning, found or not, then Continue to the score. */
  const summary = (pairs: MarkingPair[], found: number, timeUp: boolean) => {
    const title = el(
      'p',
      'memory-result',
      timeUp ? `Time’s up. You found ${found} of ${pairs.length} pairs.` : `You found all ${pairs.length} pairs.`,
    )
    title.tabIndex = -1
    const list = el('ul', 'memory-pairs')
    list.setAttribute('aria-label', 'The pairs')
    for (const pair of pairs) {
      const { marking, item, phrase } = pair
      const row = el('li')
      const sign = el('span', 'memory-sign')
      sign.append(markingSvg(doc, pair) ?? german(markingName(marking)))
      const text = el('span', 'memory-pair-text')
      const meaning = el('span', 'memory-meaning')
      meaning.append(german(item.de), `: ${item.en[0]}`)
      text.append(german(phrase.de, 'memory-pair-phrase'), el('span', undefined, phrase.en[0]), meaning)
      const hear = button('flashcards-listen scene-replay memory-listen', '', () => void play(pair))
      hear.innerHTML = SPEAKER_ICON
      hear.setAttribute('aria-label', `Listen: ${phrase.de}`)
      row.append(sign, text, hear)
      list.append(row)
    }
    const next = button('minigame-play', 'Continue', () => {
      player?.stop()
      ctx.end()
    })
    ctx.root.replaceChildren(title, list, next)
    title.focus()
  }

  void load()

  return {
    stop() {
      stopped = true
      stopClock()
      cancelTimeout()
      player?.stop()
    },
  }
}
