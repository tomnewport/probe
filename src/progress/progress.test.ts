// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Attempt, SettingValue } from '../learner/repository'
import { mountProgress, type ProgressRepository } from './progress'

const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '')

// Wednesday 2 December 2026, noon local time.
const NOW = new Date(2026, 11, 2, 12).getTime()

class MemoryRepo implements ProgressRepository {
  ranges: { from?: number; to?: number }[] = []
  settings = new Map<string, SettingValue>()
  constructor(public attempts: Attempt[] = []) {}
  async listProgress() { return [] }
  async getSetting(key: string) { return this.settings.get(key) }
  async setSetting(id: string, value: SettingValue) { this.settings.set(id, value); return { id, value, updatedAt: NOW } }
  async listAttempts(range: { from?: number; to?: number } = {}) {
    this.ranges.push(range)
    const { from = -Infinity, to = Infinity } = range
    return this.attempts.filter((a) => from <= a.at && a.at < to)
  }
}

let n = 0
const attempt = (exerciseType: string, day: number, responseMs: number, correct = true): Attempt => ({
  id: `a${n++}`,
  updatedAt: 1,
  itemId: 'item',
  exerciseType,
  correct,
  responseMs,
  at: new Date(2026, 10, 30 + day, 10).getTime(),
})

const root = () => document.getElementById('progress')!
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim()

async function show(repo: ProgressRepository | Promise<ProgressRepository>) {
  const progress = mountProgress({ root: root(), repo: Promise.resolve(repo), content: Promise.resolve({ tracks: [], lessons: [] }), now: () => NOW })
  await progress.onScreen('progress')
  return progress
}

beforeEach(() => {
  document.body.innerHTML = body
})

describe('Progress screen: speed', () => {
  it('renders into the Progress screen of index.html', () => {
    expect(root().closest('section[data-screen="progress"]')).not.toBeNull()
  })

  it('draws one Monday-to-Sunday chart per exercise type, from this week’s stored attempts', async () => {
    const repo = new MemoryRepo([
      attempt('flashcard-de-en', 0, 3000),
      attempt('flashcard-de-en', 0, 1000),
      attempt('flashcard-de-en', 0, 2000),
      attempt('flashcard-de-en', 2, 1500),
      attempt('listening', 1, 4000),
      attempt('listening', -1, 9000), // last week
    ])
    await show(repo)
    expect(repo.ranges).toEqual([{ from: new Date(2026, 10, 30).getTime(), to: new Date(2026, 11, 7).getTime() }])

    const figures = [...root().querySelectorAll('figure')]
    expect(figures.map((f) => text(f.querySelector('figcaption')))).toEqual([
      'Flashcards, German to English',
      'Listening',
    ])
    const days = [...figures[0].querySelectorAll('.speed-day')].map((t) => t.textContent)
    expect(days).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    expect(figures[0].querySelectorAll('.speed-bar')).toHaveLength(2)
    expect([...figures[0].querySelectorAll('.speed-value')].map((t) => t.textContent)).toEqual([
      '2.0', '–', '1.5', '–', '–', '–', '–',
    ])
  })

  it('makes clear that lower is better', async () => {
    await show(new MemoryRepo([attempt('listening', 1, 4000)]))
    expect(text(root().querySelector('.speed-hint'))).toBe('Lower is better: shorter bars mean faster answers.')
    const chart = root().querySelector('svg')!
    expect(chart.getAttribute('aria-label')).toContain('lower is better')
    expect(text(root().querySelector('caption'))).toContain('lower is better')
  })

  it('gives each chart a text alternative listing every day', async () => {
    await show(new MemoryRepo([attempt('listening', 1, 4000)]))
    const chart = root().querySelector('svg')!
    expect(chart.getAttribute('role')).toBe('img')
    expect(chart.getAttribute('aria-label')).toBe(
      'Listening, median seconds by day, lower is better: Monday no answers, Tuesday 4.0 s, Wednesday no answers, ' +
        'Thursday no answers, Friday no answers, Saturday no answers, Sunday no answers',
    )
  })

  it('offers the figures as a table, a column per exercise type and a row per day', async () => {
    await show(new MemoryRepo([attempt('flashcard-de-en', 0, 2000), attempt('listening', 1, 4000)]))
    const table = root().querySelector('details table')!
    expect([...table.querySelectorAll('thead th')].map(text)).toEqual(['Day', 'Flashcards, German to English', 'Listening'])
    const rows = [...table.querySelectorAll('tbody tr')].map((r) => [...r.children].map(text))
    expect(rows[0]).toEqual(['Monday', '2.0 s', '–'])
    expect(rows[1]).toEqual(['Tuesday', '–', '4.0 s'])
    expect(rows).toHaveLength(7)
    expect([...table.querySelectorAll('thead th')].map((th) => th.getAttribute('scope'))).toEqual(['col', 'col', 'col'])
    expect(table.querySelector('tbody th')!.getAttribute('scope')).toBe('row')
  })

  it('draws every chart on one scale, so bar heights compare across exercise types', async () => {
    await show(new MemoryRepo([attempt('a', 0, 2000), attempt('b', 0, 4000)]))
    const heights = [...root().querySelectorAll('.speed-bar')].map((bar) => {
      const d = bar.getAttribute('d')!
      const [, top] = d.match(/V([\d.]+)/)!
      return Number(top)
    })
    // b's bar (4 s, the scale's top) reaches higher (a smaller y) than a's (2 s).
    expect(heights[1]).toBeLessThan(heights[0])
  })

  it('counts only correct answers, and says so when there are none this week', async () => {
    await show(new MemoryRepo([attempt('listening', 1, 4000, false)]))
    expect(root().querySelector('figure')).toBeNull()
    expect(text(root())).toContain('No correct answers yet this week.')
  })

  it('says so when attempts can’t be read', async () => {
    const repo = new MemoryRepo()
    repo.listAttempts = () => Promise.reject(new Error('blocked'))
    await show(repo)
    expect(text(root())).toBe('Your progress is unavailable right now.')
  })

  it('re-renders each time the screen is shown', async () => {
    const repo = new MemoryRepo()
    const progress = await show(repo)
    expect(root().querySelector('figure')).toBeNull()
    repo.attempts.push(attempt('listening', 1, 4000))
    await progress.onScreen('today')
    await progress.onScreen('progress')
    expect(root().querySelectorAll('figure')).toHaveLength(1)
  })
})
