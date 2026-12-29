// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContentBundle } from '../../content/schema'
import { germanNumber } from '../../content/track-helpers'
import type { MinigameResult } from '../minigame'
import { MINIGAMES, seededRandom } from '../registry'
import { runMinigame } from '../runner'
import {
  AUDIO_WAIT_MS,
  BAR_POINTS,
  createTaktSchlange,
  END_PAUSE_MS,
  LIVES,
  QUICK_POINTS,
  STEP_MS,
  swipeDirection,
  TAKT_SCHLANGE_ID,
  taktSchlange,
} from './game'
import { SIZE, type Direction } from './snake'

const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../../content/bundle.json'), 'utf8')) as ContentBundle
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim()
const KEY: Record<Direction, string> = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' }

let stopLast = () => {}

function setup({ content = bundle, playAudio = vi.fn(async (_: { text: string }) => {}) } = {}) {
  const root = document.createElement('div')
  document.body.replaceChildren(root)
  const ended: MinigameResult[] = []
  const stopAudio = vi.fn()
  const run = runMinigame({
    root,
    game: createTaktSchlange({ playAudio, stopAudio }),
    content,
    random: seededRandom(5),
    onEnd: (r) => ended.push(r),
  })
  stopLast = () => run.stop()
  const q = <T extends Element>(sel: string) => root.querySelector<T>(sel)
  const button = (label: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => (b.getAttribute('aria-label') ?? text(b)) === label)
  const key = (d: Direction, target: EventTarget = document) => {
    const e = new KeyboardEvent('keydown', { key: KEY[d], bubbles: true, cancelable: true })
    target.dispatchEvent(e)
    return e
  }
  const cell = (el: HTMLElement) => ({ x: Number(el.dataset.x), y: Number(el.dataset.y) })
  const head = () => cell(q<HTMLElement>('.schlange-segment[data-head]')!)
  const body = () => [...root.querySelectorAll<HTMLElement>('.schlange-segment')].map(cell)
  const foods = () => [...root.querySelectorAll<HTMLElement>('.schlange-food')].map((el) => ({ ...cell(el), bar: Number(el.dataset.bar), el }))
  const target = () => Number(text(q('.schlange-next'))!.match(/Takt (\d+)$/)![1])
  const status = () => text(q('.schlange-status'))
  const facts = () => text(q('.schlange-facts'))
  const score = () => Number(text(q('.minigame-score'))!.replace('Score: ', ''))

  /** Steers to the food showing `bar` by the shortest way round everything else, a step at a time. */
  const goTo = (bar: number) => {
    const goal = foods().find((f) => f.bar === bar)!
    for (let i = 0; i < 60; i++) {
      const wall = new Set([...body(), ...foods().filter((f) => f.bar !== bar)].map((c) => `${c.x},${c.y}`))
      const queue: { x: number; y: number; first?: Direction }[] = [head()]
      const seen = new Set([`${head().x},${head().y}`])
      let first: Direction | undefined
      while (queue.length && !first) {
        const at = queue.shift()!
        for (const [d, dx, dy] of [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]] as const) {
          const x = (at.x + dx + SIZE) % SIZE
          const y = (at.y + dy + SIZE) % SIZE
          if (seen.has(`${x},${y}`) || wall.has(`${x},${y}`)) continue
          seen.add(`${x},${y}`)
          if (x === goal.x && y === goal.y) first = at.first ?? d
          queue.push({ x, y, first: at.first ?? d })
        }
      }
      if (!first) throw new Error('no way through')
      key(first)
      vi.advanceTimersToNextTimer()
      if (head().x === goal.x && head().y === goal.y) return
      if (button('Continue') || button('See your score')) return
    }
    throw new Error('never got there')
  }
  return { root, run, ended, playAudio, stopAudio, q, button, key, head, body, foods, target, status, facts, score, goTo }
}

describe('Takt-Schlange', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    stopLast()
    vi.useRealTimers()
  })

  it('is registered with a stable id', () => {
    expect(TAKT_SCHLANGE_ID).toBe('takt-schlange')
    expect(taktSchlange.id).toBe(TAKT_SCHLANGE_ID)
    expect(MINIGAMES).toContain(taktSchlange)
  })

  it('offers Wagner only when the content has its bars', () => {
    expect(setup().button('Wagner: bars over 1000')).toBeDefined()
    const without = { ...bundle, lessons: bundle.lessons.filter((l) => !l.id.startsWith('wagner.')) }
    const t = setup({ content: without })
    expect(t.button('Wagner: bars over 1000')).toBeUndefined()
    expect(t.button('Bars up to 999')).toBeDefined()
  })

  it('shows the target in figures and five numbers in words, and waits for a steer', () => {
    const t = setup()
    t.button('Wagner: bars over 1000')!.click()
    expect(t.target()).toBeGreaterThanOrEqual(1000)
    expect(t.foods()).toHaveLength(5)
    expect(t.foods().map((f) => f.bar)).toContain(t.target())
    for (const f of t.foods()) {
      expect(f.bar).toBeGreaterThanOrEqual(1000)
      expect(f.el.textContent).toBe(germanNumber(f.bar))
    }
    const before = t.head()
    vi.advanceTimersByTime(10_000)
    expect(t.head()).toEqual(before)
    t.button('Up')!.click()
    vi.advanceTimersByTime(STEP_MS.wagner[0])
    expect(t.head()).toEqual({ x: before.x, y: before.y - 1 })
  })

  it('scores, says and grows on the right bar, then asks for the next in the count', () => {
    const t = setup()
    t.button('Bars up to 999')!.click()
    const bar = t.target()
    const length = t.body().length
    t.goTo(bar)
    expect(t.playAudio).toHaveBeenLastCalledWith({ text: germanNumber(bar) })
    expect(t.score()).toBeGreaterThanOrEqual(BAR_POINTS)
    expect(t.score()).toBeLessThanOrEqual(BAR_POINTS + QUICK_POINTS)
    expect(t.status()).toBe(`Richtig: Takt ${bar}, ${germanNumber(bar)}. +${t.score()}`)
    expect(t.body()).toHaveLength(length + 1)
    expect(t.target()).toBe(bar + 1)
    expect(t.foods().map((f) => f.bar)).toContain(bar + 1)
  })

  it('explains a decoy, takes a life, and carries on with the same bar', () => {
    const t = setup()
    t.button('Bars up to 999')!.click()
    const bar = t.target()
    const decoy = t.foods().find((f) => f.bar !== bar)!
    t.goTo(decoy.bar)
    expect(t.status()).toContain(`That was ${germanNumber(decoy.bar)}, ${decoy.bar}`)
    expect(t.status()).toContain(`Takt ${bar} is ${germanNumber(bar)}.`)
    expect(t.playAudio).toHaveBeenLastCalledWith({ text: germanNumber(bar) })
    expect(decoy.el.dataset.outcome).toBe('wrong')
    expect(t.foods().find((f) => f.bar === bar)!.el.dataset.outcome).toBe('target')
    expect(t.facts()).toContain(`Lives ${LIVES - 1}`)
    expect(t.score()).toBe(0)
    const stuck = t.head()
    t.key('up')
    vi.advanceTimersByTime(5000)
    expect(t.head()).toEqual(stuck)
    t.button('Continue')!.click()
    expect(t.target()).toBe(bar)
    t.goTo(bar)
    expect(t.target()).toBe(bar + 1)
  })

  it('ends when the lives run out', () => {
    const t = setup()
    t.button('Bars up to 999')!.click()
    for (let i = 0; i < LIVES; i++) {
      if (i) t.button('Continue')!.click()
      t.goTo(t.foods().find((f) => f.bar !== t.target())!.bar)
    }
    expect(t.ended).toHaveLength(0)
    t.button('See your score')!.click()
    expect(t.ended).toEqual([expect.objectContaining({ gameId: TAKT_SCHLANGE_ID, score: 0 })])
  })

  it('ends after every bar, once the last one has been said', async () => {
    let finish = () => {}
    const t = setup({ playAudio: vi.fn(() => new Promise<void>((r) => (finish = r))) })
    t.button('Wagner: bars over 1000')!.click()
    for (let i = 0; i < 12; i++) t.goTo(t.target())
    expect(text(t.q('.schlange-next'))).toBe('All bars counted')
    await vi.advanceTimersByTimeAsync(END_PAUSE_MS + 500)
    expect(t.ended).toHaveLength(0)
    finish()
    await vi.advanceTimersByTimeAsync(0)
    expect(t.ended).toHaveLength(1)
    expect(t.ended[0].score).toBeGreaterThanOrEqual(12 * BAR_POINTS)
    await vi.advanceTimersByTimeAsync(AUDIO_WAIT_MS)
    expect(t.ended).toHaveLength(1)
  })

  it('doesn’t wait for ever for the last bar to be said', async () => {
    const t = setup({ playAudio: vi.fn(() => new Promise<void>(() => {})) })
    t.button('Bars up to 999')!.click()
    for (let i = 0; i < 12; i++) t.goTo(t.target())
    await vi.advanceTimersByTimeAsync(AUDIO_WAIT_MS)
    expect(t.ended).toHaveLength(1)
  })

  it('pauses, and sets off again with a steer; paused time costs no points', () => {
    const t = setup()
    t.button('Bars up to 999')!.click()
    expect(t.q<HTMLElement>('.schlange-pause')!.style.visibility).toBe('hidden')
    t.key('up')
    t.button('Pause')!.click()
    const at = t.head()
    vi.advanceTimersByTime(60_000)
    expect(t.head()).toEqual(at)
    expect(t.status()).toContain('Paused.')
    t.goTo(t.target())
    expect(t.score()).toBeGreaterThan(BAR_POINTS)
  })

  it('leaves arrow keys alone in a field and before the round', () => {
    const t = setup()
    expect(t.key('up').defaultPrevented).toBe(false)
    t.button('Bars up to 999')!.click()
    const field = document.createElement('textarea')
    document.body.append(field)
    expect(t.key('up', field).defaultPrevented).toBe(false)
    expect(t.key('up').defaultPrevented).toBe(true)
  })

  it('stops moving and talking when the learner leaves', () => {
    const t = setup()
    t.button('Bars up to 999')!.click()
    t.key('up')
    t.run.stop()
    expect(t.stopAudio).toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    expect(t.key('down').defaultPrevented).toBe(false)
  })

  it('reads swipes', () => {
    expect(swipeDirection(5, 10)).toBeNull()
    expect(swipeDirection(-40, 10)).toBe('left')
    expect(swipeDirection(40, 10)).toBe('right')
    expect(swipeDirection(10, -40)).toBe('up')
    expect(swipeDirection(10, 40)).toBe('down')
  })
})
