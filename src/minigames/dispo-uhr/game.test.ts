// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContentBundle } from '../../content/schema'
import type { MinigameResult } from '../minigame'
import { MINIGAMES, seededRandom } from '../registry'
import { runMinigame } from '../runner'
import { LEVELS, planSlips, SLIPS_PER_LEVEL } from './clock'
import {
  callNames,
  CALL_VOCAB_IDS,
  createDispoUhr,
  DISPO_UHR_ID,
  dispoUhr,
  LESSON_WORD_MS,
  SLIP_MS,
  SLIP_POINTS,
  SLOW_RATE,
  type PlayTime,
} from './game'

const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../../content/bundle.json'), 'utf8')) as ContentBundle
const SEED = 7
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim()

function setup(playTime: PlayTime = vi.fn(async () => {})) {
  const root = document.createElement('div')
  document.body.replaceChildren(root)
  const ended: MinigameResult[] = []
  const stopTime = vi.fn()
  const game = createDispoUhr({ playTime, stopTime })
  const run = runMinigame({ root, game, content: bundle, random: seededRandom(SEED), onEnd: (r) => ended.push(r) })
  // The same plan the game makes from the same seed and content.
  const slips = planSlips(seededRandom(SEED), callNames(bundle))
  const q = <T extends Element>(sel: string) => root.querySelector<T>(sel)
  const tiles = () => [...root.querySelectorAll<HTMLButtonElement>('.dispo-tile')]
  const tap = (word: string) => {
    const tile = tiles().find((b) => b.textContent === word && b.dataset.used !== 'true')!
    tile.click()
  }
  const fall = () => Number(q<HTMLElement>('.dispo-lane')!.style.getPropertyValue('--fall'))
  const score = () => text(q('.minigame-score'))
  const button = (label: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => text(b) === label)
  return { root, run, ended, slips, q, tiles, tap, fall, score, button, playTime, stopTime }
}

/** Lets promise callbacks run (the game waits for audio before moving on). */
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

describe('Dispo-Uhr', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is registered with a stable id', () => {
    expect(DISPO_UHR_ID).toBe('dispo-uhr')
    expect(MINIGAMES).toContain(dispoUhr)
    expect(dispoUhr.id).toBe('dispo-uhr')
  })

  it('takes the calls from the shared content', () => {
    const names = callNames(bundle)
    expect(names.length).toBe(CALL_VOCAB_IDS.length)
    expect(names).toContain('Bühnenprobe')
    expect(callNames({ ...bundle, vocab: [] })).toEqual([])
  })

  it('shows a call on a slip that falls on a timer, with the words as tiles', () => {
    const g = setup()
    const slip = g.slips[0]
    expect(text(g.q('.dispo-level'))).toBe('Level 1 of 3: Full hours')
    expect(text(g.q('.dispo-status'))).toBe(`Level 1: Full hours. Next call: ${text(g.q('.dispo-time'))}, ${slip.call}`)
    expect(text(g.q('.dispo-time'))).toBe(`${String(Math.floor(slip.time / 60)).padStart(2, '0')}:00`)
    expect(text(g.q('.dispo-call'))).toBe(slip.call)
    expect(g.q('.dispo-call')!.getAttribute('lang')).toBe('de')
    expect(g.tiles().map((b) => b.textContent)).toEqual(slip.tiles)
    expect(g.tiles().every((b) => b.lang === 'de' && b.type === 'button')).toBe(true)
    expect(g.q('.dispo-tiles')!.getAttribute('role')).toBe('group')
    // The tiles' group label names the call, so it is read when focus lands on a tile.
    expect(g.q('.dispo-tiles')!.getAttribute('aria-label')).toBe(
      `Words for ${text(g.q('.dispo-time'))}, ${slip.call}, in the order they are said`,
    )
    expect(g.q('.dispo-slip')!.hasAttribute('aria-label')).toBe(false)
    expect(g.q('.dispo-timer')!.getAttribute('role')).toBe('timer')
    expect(text(g.q('.dispo-timer'))).toBe(`${SLIP_MS / 1000} s`)
    expect(g.fall()).toBe(0)

    vi.advanceTimersByTime(SLIP_MS / 2)
    expect(g.fall()).toBeCloseTo(0.5, 1)
    expect(text(g.q('.dispo-timer'))).toBe(`${Math.ceil(SLIP_MS / 2000)} s`)
  })

  it('accepts the words tapped in spoken order, scores by time left and plays the time', async () => {
    const g = setup()
    const slip = g.slips[0]
    vi.advanceTimersByTime(3000)
    for (const [i, word] of slip.answer.entries()) {
      g.tap(word)
      expect(text(g.q('.dispo-said'))).toBe(slip.answer.slice(0, i + 1).join(' '))
    }
    const points = SLIP_POINTS + (SLIP_MS - 3000) / 1000
    expect(g.score()).toBe(`Score: ${points}`)
    expect(text(g.q('.dispo-status'))).toContain(`„${slip.answer.join(' ')}“`)
    expect(g.playTime).toHaveBeenCalledWith({ text: slip.answer.join(' ') }, { slow: false })

    // Moves on to the next call once the time has been played.
    await flush()
    expect(g.tiles().map((b) => b.textContent)).toEqual(g.slips[1].tiles)
    expect(document.activeElement).toBe(g.tiles()[0])
    // The label moves on with the call, so the new time is announced with the focused tile.
    expect(g.q('.dispo-tiles')!.getAttribute('aria-label')).toBe(
      `Words for ${text(g.q('.dispo-time'))}${g.slips[1].call ? `, ${g.slips[1].call}` : ''}, in the order they are said`,
    )
    // Focus stays inside the group, so the live status line announces the new call.
    const next = `Next call: ${text(g.q('.dispo-time'))}${g.slips[1].call ? `, ${g.slips[1].call}` : ''}`
    expect(text(g.q('.dispo-status'))).toBe(
      g.slips[1].level === slip.level ? next : `Level ${g.slips[1].level.number}: ${g.slips[1].level.title}. ${next}`,
    )
  })

  it('replays a call missed by a wrong tap slowly, as the lesson', async () => {
    const g = setup()
    const slip = g.slips[0]
    const wrong = slip.tiles.find((w) => w !== slip.answer[0])!
    g.tap(wrong)
    expect(g.score()).toBe('Score: 0')
    expect(text(g.q('.dispo-status'))).toBe(
      `Not „${wrong}“. ${text(g.q('.dispo-time'))} is „${slip.answer.join(' ')}“. Listen again, slowly.`,
    )
    expect(g.q<HTMLElement>('.dispo-slip')!.dataset.outcome).toBe('missed')
    expect(g.stopTime).toHaveBeenCalled()
    expect(g.playTime).toHaveBeenCalledWith({ text: slip.answer.join(' ') }, { slow: true })
    expect(g.tiles().every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true)

    // The slip falls again, in step with the words, while the answer's words light up in spoken order.
    expect(text(g.q('.dispo-said'))).toBe(slip.answer[0])
    expect(g.fall()).toBe(0)
    for (let i = 1; i < slip.answer.length; i++) {
      vi.advanceTimersByTime(LESSON_WORD_MS)
      expect(text(g.q('.dispo-said'))).toBe(slip.answer.slice(0, i + 1).join(' '))
    }
    const lit = g.tiles().filter((b) => b.dataset.lesson)
    expect(lit.sort((a, b) => Number(a.dataset.lesson) - Number(b.dataset.lesson)).map((b) => b.textContent)).toEqual(
      slip.answer,
    )
    expect(g.fall()).toBeGreaterThan(0)
    expect(g.fall()).toBeLessThan(1)
    // A tap during the lesson does nothing.
    g.tap(slip.answer[0])
    expect(g.score()).toBe('Score: 0')

    vi.advanceTimersByTime(LESSON_WORD_MS)
    await flush()
    expect(g.fall()).toBe(1)
    const cont = g.button('Continue')!
    expect(document.activeElement).toBe(cont)
    g.button('Listen again')!.click()
    expect(g.playTime).toHaveBeenLastCalledWith({ text: slip.answer.join(' ') }, { slow: true })

    const stops = g.stopTime.mock.calls.length
    cont.click()
    // A replay still playing is stopped before the next call falls.
    expect(g.stopTime.mock.calls.length).toBe(stops + 1)
    expect(g.tiles().map((b) => b.textContent)).toEqual(g.slips[1].tiles)
    expect(g.q<HTMLElement>('.dispo-slip')!.dataset.outcome).toBeUndefined()
    expect(g.button('Continue')).toBeUndefined()
  })

  it('replays a call that lands before it is answered', async () => {
    const g = setup()
    const slip = g.slips[0]
    g.tap(slip.answer[0])
    vi.advanceTimersByTime(SLIP_MS)
    expect(text(g.q('.dispo-status'))).toMatch(/^Too late\. /)
    expect(g.playTime).toHaveBeenCalledWith({ text: slip.answer.join(' ') }, { slow: true })
    expect(g.score()).toBe('Score: 0')
    vi.advanceTimersByTime(slip.answer.length * LESSON_WORD_MS)
    await flush()
    expect(g.button('Continue')).toBeDefined()
  })

  it('moves on from the lesson even if the audio never finishes', async () => {
    const g = setup(vi.fn(() => new Promise<void>(() => {})))
    g.tap(g.slips[0].tiles.find((w) => w !== g.slips[0].answer[0])!)
    vi.advanceTimersByTime(10_000)
    await flush()
    expect(g.button('Continue')).toBeDefined()
  })

  it('ramps through the levels and ends the round after the last call', async () => {
    const g = setup()
    const levels: string[] = []
    for (const [i, slip] of g.slips.entries()) {
      levels.push(text(g.q('.dispo-level'))!)
      // Every call is announced in the status line; the first of a level also names the level.
      const next = `Next call: ${text(g.q('.dispo-time'))}${slip.call ? `, ${slip.call}` : ''}`
      expect(text(g.q('.dispo-status'))).toBe(
        i % SLIPS_PER_LEVEL === 0 ? `Level ${slip.level.number}: ${slip.level.title}. ${next}` : next,
      )
      slip.answer.forEach((w) => g.tap(w))
      await flush()
    }
    expect(levels).toEqual(LEVELS.flatMap((l) => Array(SLIPS_PER_LEVEL).fill(`Level ${l.number} of 3: ${l.title}`)))
    expect(g.ended).toHaveLength(1)
    expect(g.ended[0].score).toBe(g.slips.length * (SLIP_POINTS + SLIP_MS / 1000))
  })

  it('stops its timers and audio when the learner leaves', () => {
    const g = setup()
    g.run.stop()
    expect(g.stopTime).toHaveBeenCalled()
    vi.advanceTimersByTime(SLIP_MS * 2)
    expect(text(g.q('.dispo-status'))).toMatch(/^Level 1: Full hours\. Next call: /)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('plays times through the shared audio player, falling back to slow speech', async () => {
    const spoken: { text: string; rate: number; lang: string }[] = []
    const synth = {
      cancel: vi.fn(),
      speak: (u: SpeechSynthesisUtterance) => {
        spoken.push({ text: u.text, rate: u.rate, lang: u.lang })
        u.onend?.call(u, new Event('end') as SpeechSynthesisEvent)
      },
    }
    vi.stubGlobal('speechSynthesis', synth)
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        lang = ''
        rate = 1
        onend: ((e: Event) => void) | null = null
        onerror: ((e: Event) => void) | null = null
        constructor(public text: string) {}
      },
    )
    try {
      const root = document.createElement('div')
      document.body.replaceChildren(root)
      runMinigame({ root, game: createDispoUhr(), content: bundle, random: seededRandom(SEED) })
      const slip = planSlips(seededRandom(SEED), callNames(bundle))[0]
      const tile = [...root.querySelectorAll<HTMLButtonElement>('.dispo-tile')].find((b) => b.textContent !== slip.answer[0])!
      tile.click()
      await flush()
      expect(spoken).toEqual([{ text: slip.answer.join(' '), rate: SLOW_RATE, lang: 'de-DE' }])
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
