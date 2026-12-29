// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContentBundle } from '../../content/schema'
import type { MinigameResult } from '../minigame'
import { MINIGAMES, seededRandom } from '../registry'
import { runMinigame } from '../runner'
import {
  createMarkierungsMemory,
  LAST_PAIR_MS,
  MARKIERUNGS_MEMORY_ID,
  markierungsMemory,
  MAX_LISTEN_MS,
  MIN_PAIR_POINTS,
  MISS_MS,
  PAIR_POINTS,
  TIME_LIMIT_MS,
} from './game'
import { loadPairs, markingSvg, pickPairs, type MarkingPair } from './pairs'

const content = resolve(__dirname, '../../../content')
const bundle = JSON.parse(readFileSync(resolve(content, 'bundle.json'), 'utf8')) as ContentBundle
const fetchFn = async (url: string) => new Response(readFileSync(resolve(content, url.replace(/^\/app\/content\//, '')), 'utf8'))
const linked = bundle.scores.flatMap((s) => s.markings ?? [])
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim()

let all: MarkingPair[]
beforeEach(async () => {
  all = await loadPairs(bundle, '/app/', fetchFn)
})

describe('pairs', () => {
  it('come from the scores’ linked markings: the marking and its rehearsal phrase', () => {
    expect(all.map((p) => [p.marking.id, p.item.id, p.phrase.id])).toEqual(linked.map((m) => [m.markingId, m.vocabId, m.usageId]))
  })

  it('leave out a score that can’t be loaded', async () => {
    const [first, ...rest] = bundle.scores.filter((s) => s.markings?.length)
    const pairs = await loadPairs(bundle, '/app/', async (url) => (url.includes(first.map!) ? new Response('', { status: 404 }) : fetchFn(url)))
    expect(pairs).toHaveLength(rest.flatMap((s) => s.markings!).length)
  })

  it('never deal two cards with the same word, phrase or printed marking', () => {
    const [a, b, c] = all
    const one = (other: MarkingPair) => {
      for (let seed = 0; seed < 10; seed++) expect(pickPairs([a, other], seededRandom(seed))).toHaveLength(1)
    }
    one({ ...b, id: 'x', item: a.item })
    one({ ...b, id: 'x', phrase: a.phrase })
    one({ ...c, id: 'x', marking: { ...c.marking, type: a.marking.type, text: a.marking.text } })
    expect(pickPairs(all, seededRandom(1), 2)).toHaveLength(2)
  })

  it('cut each marking out of its score with only the glyphs it uses', () => {
    const ids = new Set<string>()
    for (const pair of all) {
      const svg = markingSvg(document, pair)!
      expect(svg, pair.id).not.toBeNull()
      expect(svg.querySelectorAll('.staff, .barLine, .note')).toHaveLength(0)
      // Cropped to the marking, with the page inside still at the whole excerpt's size.
      const [x, y, w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number)
      const [bx, by, bw, bh] = pair.marking.box
      expect(x <= bx && y <= by && x + w >= bx + bw && y + h >= by + bh, pair.id).toBe(true)
      expect(svg.querySelector('svg')!.getAttribute('width')).toBe('1100')
      expect(svg.querySelectorAll(`.${pair.marking.type}`)).toHaveLength(1)
      for (const use of svg.querySelectorAll('use')) {
        expect([...svg.querySelectorAll('defs > *')].map((d) => `#${d.id}`)).toContain(use.getAttribute('href'))
      }
      ids.add(svg.id)
    }
    expect(ids.size).toBe(all.length)
  })
})

describe('Markierungs-Memory', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function setup({ timed = false, playAudio = vi.fn(async (_: { audioId?: string; text: string }) => {}), fetch = fetchFn } = {}) {
    const root = document.createElement('div')
    document.body.replaceChildren(root)
    const ended: MinigameResult[] = []
    const run = runMinigame({
      root,
      game: createMarkierungsMemory({ base: '/app/', fetchFn: fetch, playAudio }),
      content: bundle,
      random: seededRandom(3),
      onEnd: (r) => ended.push(r),
    })
    await vi.advanceTimersByTimeAsync(0)
    const button = (label: RegExp) => [...root.querySelectorAll('button')].find((b) => label.test(text(b)!))
    const cards = () => [...root.querySelectorAll<HTMLButtonElement>('.memory-card')]
    const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
    if (button(/No time limit/)) button(timed ? /Against the clock/ : /No time limit/)!.click()

    // Finds each card's pair by turning it over: the phrase from what is played, the marking from its cut-out.
    const phraseOf = (card: HTMLButtonElement) => all.find((p) => card.getAttribute('aria-label')!.includes(`: ${p.phrase.de}`))
    const partners = async (): Promise<[HTMLButtonElement, HTMLButtonElement][]> => {
      const words = button(/Show the words/)!
      words.click()
      const found = new Map<string, HTMLButtonElement[]>()
      const marks = cards().filter((c) => c.dataset.kind === 'marking')
      const phrases = cards().filter((c) => c.dataset.kind === 'phrase')
      for (const p of phrases) {
        p.click()
        const pair = phraseOf(p)!
        let picked = true
        for (const m of marks) {
          if (m.dataset.state === 'paired') continue
          if (!picked) p.click()
          picked = false
          m.click()
          if (m.dataset.state === 'paired') {
            found.set(pair.id, [m, p])
            break
          }
        }
      }
      words.click()
      return [...found.values()] as [HTMLButtonElement, HTMLButtonElement][]
    }
    return { root, run, ended, button, cards, settle, partners, playAudio, status: () => text(root.querySelector('.memory-status')), score: () => text(root.querySelector('.minigame-score')) }
  }
  /** The layout for the seed, learned from one throwaway round: card indexes, marking then phrase. */
  async function layout() {
    const g = await setup()
    const all = g.cards()
    const pairs = (await g.partners()).map(([m, p]) => [all.indexOf(m), all.indexOf(p)] as const)
    g.run.stop()
    expect(pairs).toHaveLength(linked.length)
    return pairs
  }

  it('is registered with a stable id', () => {
    expect(MARKIERUNGS_MEMORY_ID).toBe('markierungs-memory')
    expect(MINIGAMES).toContain(markierungsMemory)
  })

  it('deals a marking and an instruction card for each pair, face down and without giving them away', async () => {
    const g = await setup()
    expect(g.cards()).toHaveLength(linked.length * 2)
    expect(g.cards().filter((c) => c.dataset.kind === 'phrase')).toHaveLength(linked.length)
    for (const c of g.cards()) expect(c.getAttribute('aria-label')).toMatch(/^Card \d+, (marking|instruction)$/)
    expect(g.root.querySelector('.memory-timer')).toHaveProperty('hidden', true)
    await g.settle(TIME_LIMIT_MS * 2)
    expect(g.cards()).toHaveLength(linked.length * 2)
  })

  it('speaks an instruction without writing it until it is paired, unless asked to', async () => {
    const [[m, p]] = await layout()
    const g = await setup()
    g.cards()[p].click()
    expect(g.playAudio).toHaveBeenCalledTimes(1)
    const said = g.playAudio.mock.calls[0][0].text
    expect(text(g.cards()[p])).toBe('')
    g.cards()[p].click()
    expect(g.playAudio).toHaveBeenCalledTimes(2)
    g.button(/Show the words/)!.click()
    expect(text(g.cards()[p])).toBe(said)
    g.button(/Show the words/)!.click()
    expect(text(g.cards()[p])).toBe('')
    g.cards()[m].click()
    expect(text(g.cards()[p])).toBe(said)
    expect(g.status()).toContain(`„${said}“`)
    expect(g.score()).toBe(`Score: ${PAIR_POINTS}`)
  })

  it('asks for one of each kind', async () => {
    const [[a], [b]] = await layout()
    const g = await setup()
    g.cards()[a].click()
    g.cards()[b].click()
    expect(g.cards()[b].dataset.state).toBe('down')
    expect(g.status()).toBe('Now turn over an instruction.')
  })

  it('turns a miss back over only after the instruction has been heard', async () => {
    const [[a], [, b]] = await layout()
    let heard = () => {}
    const g = await setup({ playAudio: vi.fn(() => new Promise<void>((r) => (heard = r))) })
    g.cards()[a].click()
    g.cards()[b].click()
    expect(g.status()).toBe('Not a pair.')
    await g.settle(MISS_MS * 2)
    expect(g.cards()[a].dataset.state).toBe('up')
    heard()
    await g.settle(MISS_MS)
    expect([a, b].map((i) => g.cards()[i].dataset.state)).toEqual(['down', 'down'])
  })

  it('turns a miss back over when the end of the speech is never reported, or at the next card', async () => {
    const [[a, p], [c, b]] = await layout()
    const g = await setup({ playAudio: vi.fn(() => new Promise<void>(() => {})) })
    g.cards()[a].click()
    g.cards()[b].click()
    await g.settle(MAX_LISTEN_MS)
    expect(g.cards()[a].dataset.state).toBe('down')
    g.cards()[a].click()
    g.cards()[b].click()
    g.cards()[c].click()
    expect([a, b, c].map((i) => g.cards()[i].dataset.state)).toEqual(['down', 'down', 'up'])
    // The turn that was cut short doesn't turn over the next one.
    g.cards()[p].click()
    await g.settle(MAX_LISTEN_MS - 1)
    expect(g.cards()[p].dataset.state).toBe('up')
  })

  it('starts the next turn with a card of the last miss, playing it again', async () => {
    const [[a, p], [wrong, b]] = await layout()
    const g = await setup()
    g.cards()[p].click()
    g.cards()[wrong].click()
    expect(g.status()).toBe('Not a pair.')
    g.cards()[p].click()
    expect(g.playAudio).toHaveBeenCalledTimes(2)
    expect([p, wrong, b].map((i) => g.cards()[i].dataset.state)).toEqual(['up', 'down', 'down'])
    g.cards()[a].click()
    expect(g.cards()[p].dataset.state).toBe('paired')
  })

  it('takes points off for misses, down to a minimum', async () => {
    const [[a, p], [, wrong]] = await layout()
    const g = await setup()
    for (let i = 0; i < PAIR_POINTS; i++) {
      g.cards()[a].click()
      g.cards()[wrong].click()
      await g.settle(MISS_MS)
    }
    g.cards()[a].click()
    g.cards()[p].click()
    expect(g.score()).toBe(`Score: ${MIN_PAIR_POINTS}`)
  })

  it('ends on every pair with its meaning, then the score', async () => {
    const pairs = await layout()
    const g = await setup()
    for (const [m, p] of pairs) {
      g.cards()[m].click()
      g.cards()[p].click()
    }
    await g.settle(LAST_PAIR_MS)
    expect(text(g.root.querySelector('.memory-result'))).toBe(`You found all ${linked.length} pairs.`)
    expect(document.activeElement).toBe(g.root.querySelector('.memory-result'))
    expect(g.root.querySelectorAll('.memory-pairs li')).toHaveLength(linked.length)
    expect(g.ended).toEqual([])
    g.button(/Continue/)!.click()
    expect(g.ended[0]).toMatchObject({ gameId: MARKIERUNGS_MEMORY_ID, score: PAIR_POINTS * linked.length })
  })

  it('timed: adds a point per second left', async () => {
    const pairs = await layout()
    const g = await setup({ timed: true })
    expect(text(g.root.querySelector('.memory-timer'))).toBe(`${TIME_LIMIT_MS / 1000} s`)
    await g.settle(10_000)
    for (const [m, p] of pairs) {
      g.cards()[m].click()
      g.cards()[p].click()
    }
    expect(g.score()).toBe(`Score: ${PAIR_POINTS * linked.length + TIME_LIMIT_MS / 1000 - 10}`)
    await g.settle(TIME_LIMIT_MS)
    expect(text(g.root.querySelector('.memory-result'))).toBe(`You found all ${linked.length} pairs.`)
  })

  it('timed: ends when the time is up', async () => {
    const [[m, p]] = await layout()
    const g = await setup({ timed: true })
    g.cards()[m].click()
    g.cards()[p].click()
    await g.settle(TIME_LIMIT_MS)
    expect(text(g.root.querySelector('.memory-result'))).toBe(`Time’s up. You found 1 of ${linked.length} pairs.`)
  })

  it('offers another try when the scores can’t be loaded', async () => {
    let online = false
    const g = await setup({ fetch: async (url) => (online ? fetchFn(url) : Promise.reject(new Error('offline'))) })
    expect(text(g.root.querySelector('.memory-error'))).toMatch(/couldn’t be loaded/)
    online = true
    g.button(/Try again/)!.click()
    await g.settle()
    expect(g.button(/No time limit/)).toBeDefined()
    expect(g.ended).toEqual([])
  })

  it('stops its timers when the learner leaves', async () => {
    const g = await setup({ timed: true })
    g.run.stop()
    expect(vi.getTimerCount()).toBe(0)
  })
})
