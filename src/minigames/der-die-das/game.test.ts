// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContentBundle } from '../../content/schema'
import type { Progress, ReviewSchedule } from '../../learner/repository'
import type { MinigameRepository, MinigameResult } from '../minigame'
import { MINIGAMES, seededRandom } from '../registry'
import { runMinigame } from '../runner'
import { CORRECT_PAUSE_MS, createDerDieDas, DER_DIE_DAS_ID, derDieDas, SORT_POINTS, swipeRoom, SWIPE_PX } from './game'
import { pickRoundNouns, timeLimit, trackNouns, type Article, type Noun } from './nouns'

const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../../content/bundle.json'), 'utf8')) as ContentBundle
const SEED = 11
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim()

function fakeRepo(progress: Pick<Progress, 'id' | 'status'>[] = []) {
  const reviews = new Map<string, ReviewSchedule>()
  const repo: MinigameRepository = {
    addAttempt: vi.fn(),
    listProgress: async () => progress.map((p) => ({ ...p, updatedAt: 0 })),
    listReviews: async () => [...reviews.values()],
    getReview: async (id) => reviews.get(id),
    putReview: async (r) => {
      const stored = { ...r, updatedAt: 0 }
      reviews.set(r.id, stored)
      return stored
    },
  }
  return { repo, reviews }
}

/** Lets the game's promise callbacks run (loading progress, adding to review). */
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

async function setup(progress: Pick<Progress, 'id' | 'status'>[] = [], withRepo = true) {
  const root = document.createElement('div')
  document.body.replaceChildren(root)
  const ended: MinigameResult[] = []
  const { repo, reviews } = fakeRepo(progress)
  const run = runMinigame({
    root,
    game: createDerDieDas(),
    content: bundle,
    repo: withRepo ? Promise.resolve(repo) : undefined,
    random: seededRandom(SEED),
    onEnd: (r) => ended.push(r),
  })
  await flush()
  // The same round the game picks from the same seed and progress.
  const nouns = pickRoundNouns(bundle, withRepo ? progress : [], seededRandom(SEED))
  const q = <T extends Element>(sel: string) => root.querySelector<T>(sel)
  const room = (a: Article) => q<HTMLButtonElement>(`.garderobe-room[data-article="${a}"]`)!
  const wrong = (n: Noun): Article => (n.article === 'der' ? 'das' : 'der')
  const score = () => text(q('.minigame-score'))
  const button = (label: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => text(b) === label)
  return { root, run, ended, nouns, reviews, q, room, wrong, score, button }
}

describe('Der-Die-Das-Garderobe', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is registered with a stable id', () => {
    expect(derDieDas.id).toBe(DER_DIE_DAS_ID)
    expect(DER_DIE_DAS_ID).toBe('der-die-das')
    expect(MINIGAMES).toContain(derDieDas)
  })

  it('asks nouns from the learner’s current track, one at a time, with der, die and das rooms', async () => {
    const t = await setup([{ id: bundle.tracks[1].lessonIds[0], status: 'started' }])
    const probeNouns = trackNouns(bundle, [bundle.tracks[1].id])
    expect(t.nouns.every((n) => probeNouns.includes(n))).toBe(true)
    expect(text(t.q('.garderobe-word'))).toBe(t.nouns[0].de)
    expect(text(t.q('.garderobe-count'))).toBe(`Noun 1 of ${t.nouns.length}`)
    expect([...t.root.querySelectorAll('.garderobe-room')].map(text)).toEqual(['der', 'die', 'das'])
    expect(t.q('.garderobe-rooms')!.getAttribute('role')).toBe('group')
  })

  it('scores a right room and moves on, giving each noun less time than the last', async () => {
    const t = await setup()
    const [first, second] = t.nouns
    expect(t.q<HTMLElement>('.garderobe-stage')!.dataset.limitMs).toBe(String(timeLimit(0)))
    vi.advanceTimersByTime(1000)
    t.room(first.article).click()
    const left = timeLimit(0) - 1000
    const points = SORT_POINTS + Math.floor(left / 1000)
    expect(t.score()).toBe(`Score: ${points}`)
    expect(text(t.q('.garderobe-status'))).toBe(`Richtig: ${first.article} ${first.de}. +${points}`)
    // Further taps during the pause are ignored.
    t.room(first.article).click()
    expect(t.score()).toBe(`Score: ${points}`)
    vi.advanceTimersByTime(CORRECT_PAUSE_MS)
    expect(text(t.q('.garderobe-word'))).toBe(second.de)
    const limit = Number(t.q<HTMLElement>('.garderobe-stage')!.dataset.limitMs)
    expect(limit).toBe(timeLimit(1))
    expect(limit).toBeLessThan(timeLimit(0))
    expect(t.reviews.size).toBe(0)
  })

  it('adds the noun to review after a wrong room, showing it with its article', async () => {
    const t = await setup()
    const noun = t.nouns[0]
    t.room(t.wrong(noun)).click()
    await flush()
    expect(t.score()).toBe('Score: 0')
    expect(text(t.q('.garderobe-status'))).toBe(`Not ${t.wrong(noun)}. It’s ${noun.article} ${noun.de}. Added to your reviews.`)
    expect(t.room(noun.article).dataset.answer).toBe('true')
    expect(t.room(t.wrong(noun)).dataset.wrong).toBe('true')
    expect([...t.reviews.keys()].sort()).toEqual([`${noun.id}:de-en`, `${noun.id}:en-de`])
    for (const r of t.reviews.values()) expect(r.due).toBeLessThanOrEqual(Date.now())
    // The next noun waits for Continue.
    vi.advanceTimersByTime(10_000)
    expect(text(t.q('.garderobe-word'))).toBe(noun.de)
    t.button('Continue')!.click()
    expect(text(t.q('.garderobe-word'))).toBe(t.nouns[1].de)
    expect(document.activeElement).toBe(t.room('der'))
  })

  it('counts running out of time as a mistake', async () => {
    const t = await setup()
    const noun = t.nouns[0]
    vi.advanceTimersByTime(timeLimit(0))
    await flush()
    expect(text(t.q('.garderobe-status'))).toBe(`Too late. It’s ${noun.article} ${noun.de}. Added to your reviews.`)
    expect(t.reviews.has(`${noun.id}:en-de`)).toBe(true)
    t.room(noun.article).click()
    expect(t.score()).toBe('Score: 0')
  })

  it('keeps an existing review’s schedule', async () => {
    const t = await setup()
    const noun = t.nouns[0]
    const existing = { id: `${noun.id}:de-en`, due: 9e12, reps: 3, lapses: 0, params: {}, updatedAt: 0 }
    t.reviews.set(existing.id, existing)
    t.room(t.wrong(noun)).click()
    await flush()
    expect(t.reviews.get(existing.id)).toBe(existing)
    expect(t.reviews.has(`${noun.id}:en-de`)).toBe(true)
  })

  it('sorts a swiped card: sideways to der or das, down to die', async () => {
    expect(swipeRoom(-SWIPE_PX, 0)).toBe('der')
    expect(swipeRoom(SWIPE_PX + 5, 10)).toBe('das')
    expect(swipeRoom(10, SWIPE_PX + 5)).toBe('die')
    expect(swipeRoom(5, 5)).toBeNull()
    expect(swipeRoom(0, -100)).toBeNull()
    expect(swipeRoom(45, -300)).toBeNull()
    expect(swipeRoom(-45, -300)).toBeNull()
    expect(swipeRoom(300, -45)).toBe('das')

    const t = await setup()
    const noun = t.nouns[0]
    const card = t.q<HTMLElement>('.garderobe-card')!
    const dir = { der: [-80, 0], die: [0, 80], das: [80, 0] }[noun.article]
    const at = (type: string, x: number, y: number) =>
      card.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, bubbles: true }))
    at('pointerdown', 100, 100)
    at('pointermove', 100 + dir[0], 100 + dir[1])
    expect(t.room(noun.article).dataset.target).toBe('true')
    at('pointerup', 100 + dir[0], 100 + dir[1])
    expect(t.score()).toMatch(/^Score: [1-9]/)
    expect(card.dataset.outcome).toBe('correct')
  })

  it('ends the round after the last noun', async () => {
    const t = await setup()
    for (const n of t.nouns) {
      t.room(n.article).click()
      vi.advanceTimersByTime(CORRECT_PAUSE_MS)
    }
    expect(t.ended).toHaveLength(1)
    expect(t.ended[0].gameId).toBe(DER_DIE_DAS_ID)
    expect(t.ended[0].score).toBeGreaterThanOrEqual(t.nouns.length * SORT_POINTS)
  })

  it('plays without learner storage, from the first track', async () => {
    const t = await setup([], false)
    const first = trackNouns(bundle, [bundle.tracks[0].id])
    expect(first.map((n) => n.de)).toContain(text(t.q('.garderobe-word')))
    t.room(t.wrong(t.nouns[0])).click()
    await flush()
    expect(text(t.q('.garderobe-status'))).toBe(`Not ${t.wrong(t.nouns[0])}. It’s ${t.nouns[0].article} ${t.nouns[0].de}.`)
  })

  it('stops its timer when the learner leaves', async () => {
    const t = await setup()
    t.run.stop()
    vi.advanceTimersByTime(60_000)
    await flush()
    expect(t.reviews.size).toBe(0)
    expect(t.ended).toHaveLength(0)
  })
})

describe('Der-Die-Das-Garderobe with a host character (#117)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reports its countdown, so the host ticks in the last 30%, and stops it when the learner answers', async () => {
    const root = document.createElement('div')
    document.body.replaceChildren(root)
    const slot = document.createElement('div')
    const reactions = { hostId: 'karl', slot, handle: vi.fn(), goalComplete: vi.fn(), playing: undefined, dispose: vi.fn() }
    const run = runMinigame({ root, game: createDerDieDas(), content: bundle, random: seededRandom(SEED), reactions })
    await flush()
    // The host sits between the score and the board, clear of the rooms.
    expect(root.children[1]).toBe(slot)
    expect(root.children[2]?.classList.contains('minigame-board')).toBe(true)
    const limit = timeLimit(0)
    vi.advanceTimersByTime(limit * 0.75)
    const timers = reactions.handle.mock.calls.map(([e]) => e).filter((e) => e.type === 'timer')
    expect(timers.at(-1)!.used).toBeGreaterThanOrEqual(0.7)
    expect(timers.at(-1)!.used).toBeLessThan(1)
    reactions.handle.mockClear()
    const noun = pickRoundNouns(bundle, [], seededRandom(SEED))[0]
    root.querySelector<HTMLButtonElement>(`.garderobe-room[data-article="${noun.article}"]`)!.click()
    expect(reactions.handle).toHaveBeenCalledWith({ type: 'timer-stop' })
    run.stop()
    expect(reactions.dispose).toHaveBeenCalled()
  })
})
