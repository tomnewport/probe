// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContentBundle } from '../../content/schema'
import type { ReviewSchedule } from '../../learner/repository'
import type { MinigameRepository, MinigameResult } from '../minigame'
import { MINIGAMES, seededRandom } from '../registry'
import { runMinigame } from '../runner'
import { createRequisitenJagd, NEXT_MS, POP_POINTS, REQUISITEN_JAGD_ID, requisitenJagd } from './game'
import { PACKS, packProps, planRound, timeLimit } from './props'

const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../../content/bundle.json'), 'utf8')) as ContentBundle
const SEED = 5
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim()
const flush = async () => {
  for (let i = 0; i < 15; i++) await Promise.resolve()
}

function setup({ withRepo = true, content = bundle }: { withRepo?: boolean; content?: ContentBundle } = {}) {
  const root = document.createElement('div')
  document.body.replaceChildren(root)
  const ended: MinigameResult[] = []
  const reviews = new Map<string, ReviewSchedule>()
  const repo: MinigameRepository = {
    addAttempt: vi.fn(),
    getReview: async (id) => reviews.get(id),
    putReview: async (r) => {
      const stored = { ...r, updatedAt: 0 }
      reviews.set(r.id, stored)
      return stored
    },
  }
  const player = Object.assign(vi.fn(async () => {}), { stop: vi.fn() })
  const run = runMinigame({
    root,
    game: createRequisitenJagd({ createPlayer: () => player }),
    content,
    repo: withRepo ? Promise.resolve(repo) : undefined,
    random: seededRandom(SEED),
    onEnd: (r) => ended.push(r),
  })
  const q = <T extends Element>(sel: string) => root.querySelector<T>(sel)
  const bubble = (key: string) => q<HTMLButtonElement>(`.jagd-bubble[data-prop="${key}"]`)!
  const choose = (id = 'requisite') => {
    q<HTMLButtonElement>(`.jagd-pack[data-pack="${id}"]`)!.click()
    return planRound(packProps(content, PACKS.find((p) => p.id === id)!), seededRandom(SEED))
  }
  const status = () => text(q('.jagd-status'))
  const score = () => text(q('.minigame-score'))
  return { root, run, ended, reviews, player, q, bubble, choose, status, score }
}

describe('Requisiten-Jagd', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is registered with a stable id', () => {
    expect(REQUISITEN_JAGD_ID).toBe('requisiten-jagd')
    expect(MINIGAMES).toContain(requisitenJagd)
  })

  it('offers the four packs, with no clock until one is chosen', () => {
    const t = setup()
    expect([...t.root.querySelectorAll('.jagd-pack-title')].map(text)).toEqual(['Requisite', 'Kostüm', 'Maske', 'Ring'])
    vi.advanceTimersByTime(60_000)
    expect(t.player).not.toHaveBeenCalled()
    expect(t.run.ended).toBe(false)
  })

  it('plays and shows the call, with the props in English until they are popped', () => {
    const t = setup()
    const [{ prop, bubbles }] = t.choose()
    expect(text(t.q('.jagd-call'))).toBe(prop.call.de)
    expect(t.player).toHaveBeenCalledWith({ audioId: prop.call.audioId, text: prop.call.de })
    expect([...t.root.querySelectorAll('.jagd-label')].map(text)).toEqual(bubbles.map((b) => b.item.en[0]))
    t.q<HTMLButtonElement>('.jagd-again')!.click()
    expect(t.player).toHaveBeenCalledTimes(2)
  })

  it('scores the called prop, shows its article, adds it to review and moves on', async () => {
    const t = setup()
    const [first, second] = t.choose()
    const { item, key } = first.prop
    vi.advanceTimersByTime(1000)
    t.bubble(key).click()
    await flush()
    const points = POP_POINTS + Math.floor((timeLimit(0) - 1000) / 1000)
    expect(t.score()).toBe(`Score: ${points}`)
    expect(t.status()).toBe(`Richtig: ${item.article} ${item.de}. +${points}. Added to your reviews.`)
    expect(text(t.bubble(key))).toBe(`${item.article} ${item.de}`)
    expect([...t.reviews.keys()].sort()).toEqual([`${item.id}:de-en`, `${item.id}:en-de`])
    // A second tap during the pause does nothing.
    t.bubble(key).click()
    expect(t.score()).toBe(`Score: ${points}`)
    vi.advanceTimersByTime(NEXT_MS)
    expect(text(t.q('.jagd-call'))).toBe(second.prop.call.de)
    expect(t.q<HTMLElement>('.jagd-stage')!.dataset.limitMs).toBe(String(timeLimit(1)))
  })

  it('misses the call when another prop is popped, naming both, and waits for Continue', async () => {
    const t = setup()
    const [first, second] = t.choose()
    const wrong = first.bubbles.find((b) => b !== first.prop)!
    t.bubble(wrong.key).click()
    await flush()
    const german = (p: typeof wrong) => `${p.item.article} ${p.item.de}`
    expect(t.score()).toBe('Score: 0')
    expect(t.status()).toBe(`Not ${german(wrong)}. Ines called for: ${german(first.prop)}. Added to your reviews.`)
    expect(t.bubble(wrong.key).dataset.outcome).toBe('wrong')
    expect(t.bubble(first.prop.key).dataset.outcome).toBe('called')
    // Only the called prop joins review, not the one popped by mistake.
    expect(t.reviews.size).toBe(2)
    expect(t.reviews.has(`${first.prop.item.id}:en-de`)).toBe(true)
    vi.advanceTimersByTime(30_000)
    expect(text(t.q('.jagd-call'))).toBe(first.prop.call.de)
    const cont = t.q<HTMLButtonElement>('.jagd-continue')!
    expect(document.activeElement).toBe(cont)
    cont.click()
    expect(text(t.q('.jagd-call'))).toBe(second.prop.call.de)
  })

  it('counts running out of time as a miss', async () => {
    const t = setup()
    const [{ prop }] = t.choose()
    vi.advanceTimersByTime(timeLimit(0))
    await flush()
    expect(t.status()).toMatch(/^Too late\. Ines called for: /)
    expect(t.reviews.size).toBe(2)
    t.bubble(prop.key).click()
    expect(t.score()).toBe('Score: 0')
  })

  it('keeps the schedule of a prop already in review', async () => {
    const t = setup()
    const [{ prop }] = t.choose()
    for (const d of ['de-en', 'en-de']) {
      const id = `${prop.item.id}:${d}`
      t.reviews.set(id, { id, due: 9e12, reps: 3, lapses: 0, params: {}, updatedAt: 0 })
    }
    t.bubble(prop.key).click()
    await flush()
    expect(t.status()).toContain('It’s already in your reviews.')
    expect([...t.reviews.values()].every((r) => r.due === 9e12)).toBe(true)
  })

  it.each(PACKS.map((p) => p.id))('ends after the last call of the %s pack, with or without storage', async (id) => {
    const t = setup({ withRepo: id !== 'ring' })
    for (const { prop } of t.choose(id)) {
      t.bubble(prop.key).click()
      await flush()
      vi.advanceTimersByTime(NEXT_MS)
    }
    expect(t.ended).toHaveLength(1)
    expect(t.ended[0].score).toBeGreaterThan(0)
  })

  it('stops the clock and the audio when the learner leaves', () => {
    const t = setup()
    t.choose()
    t.run.stop()
    expect(t.player.stop).toHaveBeenCalled()
    vi.advanceTimersByTime(60_000)
    expect(t.status()).toBe('')
    expect(t.ended).toEqual([])
  })

  it('says so when the bundle has no props', () => {
    const t = setup({ content: { ...bundle, lines: [] } })
    expect(t.status()).toBe('There are no props to call for yet.')
  })
})
