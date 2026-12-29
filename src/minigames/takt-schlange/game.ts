/**
 * Takt-Schlange: steer a snake to the next bar in the count, written out in German, past
 * decoys that sound like it or sit beside it in the count. Each bar is spoken as it is eaten.
 * The Wagner pack counts in four-digit bars.
 */
import { germanNumber } from '../../content/track-helpers'
import { createAudioPlayer, type PlayAudio } from '../../learn/first-exposure'
import { setLessonProgress } from '../../shell/lesson'
import type { Minigame, MinigameContext, MinigameSession } from '../minigame'
import { BARS_PER_PASSAGE, DECOYS, decoysFor, numberParts, planBars, soundAlikes, wagnerBars, type DecoyKind, type PackId } from './bars'
import { advance, foodCells, newSnake, nextHead, sameCell, SIZE, steer, type Cell, type Direction, type Snake } from './snake'

/** Never change once published: it is the route `#/speed/takt-schlange`. */
export const TAKT_SCHLANGE_ID = 'takt-schlange'

/** Time per step in each passage. Four-digit numbers take longer to read, so Wagner is slower. */
export const STEP_MS: Record<PackId, readonly number[]> = {
  probe: [420, 370, 320],
  wagner: [500, 450, 400],
}
export const LIVES = 3
/** Points for a bar: this, plus `QUICK_POINTS` less one for each second it took. */
export const BAR_POINTS = 10
export const QUICK_POINTS = 10
/** After the last bar, the round ends once it has been said: at least the first, at most the second. */
export const END_PAUSE_MS = 1200
export const AUDIO_WAIT_MS = 4000
/** How far (px) a finger moves before it counts as a swipe. */
export const SWIPE_PX = 24

const KEYS: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }
const PAD: readonly [Direction, string][] = [
  ['left', '←'],
  ['up', '↑'],
  ['down', '↓'],
  ['right', '→'],
]
const START_HINT = 'Swipe, or press an arrow, to set off.'

export interface TaktSchlangeOptions {
  /** Says a number. Defaults to the shared audio player, i.e. German speech synthesis: numbers have no clips. */
  playAudio?: PlayAudio
  /** Stops a number still being said. Paired with `playAudio`. */
  stopAudio?: () => void
  /** The clock in ms; tests use fake timers. */
  now?: () => number
}

export function createTaktSchlange(options: TaktSchlangeOptions = {}): Minigame {
  return {
    id: TAKT_SCHLANGE_ID,
    title: 'Takt-Schlange',
    description: 'Steer the snake to the next bar number, past the ones that sound like it.',
    start: (ctx) => startRound(ctx, options),
  }
}

/** The game, as registered. */
export const taktSchlange = createTaktSchlange()

/** The way a drag points, or null while it is too short to tell. */
export function swipeDirection(dx: number, dy: number): Direction | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return null
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'left' : 'right'
  return dy < 0 ? 'up' : 'down'
}

interface Food extends Cell {
  bar: number
  /** What makes it a decoy; absent on the target. */
  decoy?: DecoyKind
  el: HTMLElement
}

function startRound(ctx: MinigameContext, options: TaktSchlangeOptions): MinigameSession {
  const doc = ctx.root.ownerDocument
  const now = options.now ?? (() => Date.now())
  const player = options.playAudio ? null : createAudioPlayer({ clips: ctx.content.audio, base: ctx.base ?? '/' })
  const playAudio = options.playAudio ?? player!
  const stopAudio = options.stopAudio ?? (() => player?.stop())
  const say = async (bar: number) => {
    try {
      await playAudio({ text: germanNumber(bar) })
    } catch {
      // The number is always written out too.
    }
  }

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const node = doc.createElement(tag)
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }
  const button = (className: string, text: string, onClick: () => void) => {
    const b = el('button', className, text)
    b.type = 'button'
    b.addEventListener('click', onClick)
    return b
  }

  /** waiting: for a steer to set off (at the start, after a miss, or paused). */
  let state: 'choosing' | 'waiting' | 'running' | 'missed' | 'over' = 'choosing'
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let pack: PackId = 'probe'
  let bars: number[] = []
  let index = 0
  let lives = LIVES
  let snake: Snake = newSnake()
  let foods: Food[] = []
  /** Time spent moving towards the current target, not counting pauses. */
  let spent = 0
  let movingSince = 0

  const next = el('p', 'schlange-next')
  next.setAttribute('role', 'status')
  const listen = button('schlange-listen', 'Listen', () => void say(bars[index]))
  const pauseButton = button('schlange-pause', 'Pause', () => pause('Paused. ' + START_HINT))
  /** Hidden without giving up its place, so the board doesn't move under the learner's finger. */
  const showPause = (show: boolean) => (pauseButton.style.visibility = show ? 'visible' : 'hidden')
  const top = el('div', 'schlange-top')
  top.append(next, listen, pauseButton)
  const facts = el('p', 'schlange-facts')
  const board = el('div', 'schlange-board')
  board.setAttribute('role', 'group')
  board.setAttribute('aria-label', 'Board')
  board.style.setProperty('--size', String(SIZE))
  const status = el('p', 'schlange-status')
  status.setAttribute('role', 'status')
  const controls = el('div', 'schlange-controls')
  const pad = PAD.map(([direction, arrow]) => {
    const b = button('schlange-steer', arrow, () => turn(direction))
    b.setAttribute('aria-label', direction[0].toUpperCase() + direction.slice(1))
    return b
  })

  const at = (node: HTMLElement, { x, y }: Cell) => {
    node.style.gridColumn = String(x + 1)
    node.style.gridRow = String(y + 1)
    node.dataset.x = String(x)
    node.dataset.y = String(y)
  }

  const segments: HTMLElement[] = []
  const drawSnake = () => {
    while (segments.length < snake.body.length) segments.push(el('span', 'schlange-segment'))
    for (const extra of segments.splice(snake.body.length)) extra.remove()
    snake.body.forEach((cell, i) => {
      at(segments[i], cell)
      if (!segments[i].isConnected) board.append(segments[i])
    })
    segments[0].dataset.head = snake.direction
    facts.textContent = `Länge ${snake.body.length} · Lives ${lives}`
  }

  const placeFoods = () => {
    for (const f of foods) f.el.remove()
    const target = bars[index]
    // The target comes first, so it is always there even if the snake leaves little room.
    const wanted: { bar: number; decoy?: DecoyKind }[] = [
      { bar: target },
      ...decoysFor(target, ctx.random).map((d) => ({ bar: d.bar, decoy: d.kind })),
    ]
    foods = foodCells(snake, 1 + DECOYS, ctx.random).map((cell, i) => {
      const food = el('span', 'schlange-food')
      food.lang = 'de'
      food.dataset.bar = String(wanted[i].bar)
      const label = el('span', 'schlange-number')
      for (const part of numberParts(wanted[i].bar)) label.append(el('span', undefined, part))
      food.append(label)
      at(food, cell)
      board.append(food)
      return { ...wanted[i], ...cell, el: food }
    })
  }

  const newTarget = () => {
    spent = 0
    movingSince = now()
    next.replaceChildren(el('span', 'schlange-label', 'Next bar:'), ` Takt ${bars[index]}`)
    placeFoods()
  }

  const clearTimer = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }
  const schedule = () => {
    clearTimer()
    timer = setTimeout(step, STEP_MS[pack][Math.floor(index / BARS_PER_PASSAGE)])
  }

  const pause = (why: string) => {
    if (state !== 'running') return
    clearTimer()
    spent += now() - movingSince
    state = 'waiting'
    showPause(false)
    status.textContent = why
  }

  const turn = (direction: Direction) => {
    if (state !== 'waiting' && state !== 'running') return
    steer(snake, direction)
    if (state === 'running') return
    state = 'running'
    movingSince = now()
    showPause(true)
    status.textContent = ''
    schedule()
  }

  const step = () => {
    const head = nextHead(snake)
    const food = foods.find((f) => sameCell(f, head))
    if (food?.decoy) {
      miss(food)
      return
    }
    if (!advance(snake, food !== undefined)) {
      miss(null)
      return
    }
    if (food) eat()
    drawSnake()
    if (state === 'running') schedule()
  }

  const eat = () => {
    const bar = bars[index]
    const seconds = Math.floor((spent + now() - movingSince) / 1000)
    const points = BAR_POINTS + Math.max(0, QUICK_POINTS - seconds)
    ctx.addScore(points)
    const said = say(bar)
    status.textContent = `Richtig: Takt ${bar}, ${germanNumber(bar)}. +${points}`
    index++
    setLessonProgress({ done: index, total: bars.length })
    if (index < bars.length) {
      newTarget()
      return
    }
    state = 'over'
    for (const f of foods) f.el.remove()
    foods = []
    showPause(false)
    next.textContent = 'All bars counted'
    const ended = () => {
      clearTimer()
      ctx.end()
    }
    timer = setTimeout(() => {
      timer = setTimeout(ended, AUDIO_WAIT_MS - END_PAUSE_MS)
      void said.then(() => {
        if (!stopped) ended()
      })
    }, END_PAUSE_MS)
  }

  /** Ate a decoy, or (null) bit itself: a life is lost, and the target is shown and said. */
  const miss = (food: Food | null) => {
    clearTimer()
    state = 'missed'
    lives--
    showPause(false)
    const bar = bars[index]
    const target = foods.find((f) => !f.decoy)
    if (target) target.el.dataset.outcome = 'target'
    if (food) food.el.dataset.outcome = 'wrong'
    const why = food
      ? `That was ${germanNumber(food.bar)}, ${food.bar}${soundAlikes(bar).includes(food.bar) ? ': it sounds similar' : ''}.`
      : 'The snake bit itself.'
    status.textContent = `${why} Takt ${bar} is ${germanNumber(bar)}.`
    void say(bar)
    drawSnake()
    const last = lives === 0
    const go = button('schlange-continue', last ? 'See your score' : 'Continue', () => {
      if (last) {
        state = 'over'
        ctx.end()
        return
      }
      state = 'waiting'
      // A bitten snake starts short again; otherwise it stays where it is.
      if (food) snake.turns = []
      else snake = newSnake()
      drawSnake()
      newTarget()
      status.textContent = START_HINT
      controls.replaceChildren(...pad)
      pad[0].focus()
    })
    controls.replaceChildren(go)
    go.focus()
  }

  const begin = (chosen: PackId) => {
    pack = chosen
    bars = planBars(pack, ctx.content, ctx.random)
    state = 'waiting'
    showPause(false)
    controls.replaceChildren(...pad)
    ctx.root.replaceChildren(top, facts, board, status, controls)
    setLessonProgress({ done: 0, total: bars.length })
    drawSnake()
    newTarget()
    status.textContent = START_HINT
  }

  // Swiping: each stretch of `SWIPE_PX` steers, so one drag can take several corners.
  let drag: { id: number; x: number; y: number } | null = null
  board.addEventListener('pointerdown', (e) => {
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
    board.setPointerCapture?.(e.pointerId)
  })
  board.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return
    const direction = swipeDirection(e.clientX - drag.x, e.clientY - drag.y)
    if (!direction) return
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
    turn(direction)
  })
  const drop = () => (drag = null)
  board.addEventListener('pointerup', drop)
  board.addEventListener('pointercancel', drop)

  // Arrow keys work wherever the focus is, except in a field (e.g. the feedback form).
  const onKey = (e: KeyboardEvent) => {
    const direction = KEYS[e.key]
    if (!direction || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    if (state !== 'waiting' && state !== 'running') return
    if ((e.target as Element | null)?.closest?.('input, textarea, select, dialog, [contenteditable]')) return
    e.preventDefault()
    turn(direction)
  }
  const onHidden = () => {
    if (doc.hidden) pause('Paused. ' + START_HINT)
  }
  doc.addEventListener('keydown', onKey)
  doc.addEventListener('visibilitychange', onHidden)

  const packs = el('div', 'schlange-packs')
  packs.setAttribute('role', 'group')
  packs.setAttribute('aria-label', 'Bar numbers')
  packs.append(button('schlange-pack', 'Bars up to 999', () => begin('probe')))
  if (wagnerBars(ctx.content).length > 0) packs.append(button('schlange-pack', 'Wagner: bars over 1000', () => begin('wagner')))
  ctx.root.replaceChildren(
    el('p', 'schlange-intro', `Eat the bars in order, one number after the next. A wrong number costs one of your ${LIVES} lives.`),
    packs,
  )

  return {
    stop() {
      stopped = true
      state = 'over'
      clearTimer()
      stopAudio()
      doc.removeEventListener('keydown', onKey)
      doc.removeEventListener('visibilitychange', onHidden)
    },
  }
}
