// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import type { Attempt, NewAttempt, Progress, ReviewSchedule, SettingValue, Writable } from '../learner/repository'
import { dayNumber } from './goals'
import { SESSION_LOG_SETTING } from './session'
import { mountToday, type TodayRepository } from './today'

// Test against the real markup in index.html and the real content bundle.
const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '')
const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../content/bundle.json'), 'utf8')) as ContentBundle

// Noon on 1 Dec 2026.
const NOW = new Date(2026, 11, 1, 12).getTime()
const DAY = 24 * 3600 * 1000

class MemoryRepo implements TodayRepository {
  progress = new Map<string, Progress>()
  reviews: ReviewSchedule[]
  attempts: Attempt[] = []
  settings = new Map<string, SettingValue>()
  constructor(progress: Writable<Progress>[] = [], dues: number[] = []) {
    for (const p of progress) this.progress.set(p.id, { ...p, updatedAt: 1 })
    this.reviews = dues.map((due, i) => ({ id: `card${i}`, due, reps: 1, lapses: 0, params: {}, updatedAt: 1 }))
  }
  async listProgress() {
    return [...this.progress.values()]
  }
  async putProgress(p: Writable<Progress>) {
    const record = { ...p, updatedAt: 2 }
    this.progress.set(p.id, record)
    return record
  }
  async getProgress(id: string) {
    return this.progress.get(id)
  }
  async listDueReviews(now: number) {
    return this.reviews.filter((r) => r.due <= now)
  }
  async getReview(id: string) {
    return this.reviews.find((r) => r.id === id)
  }
  async putReview(r: Writable<ReviewSchedule>) {
    const record = { ...r, updatedAt: 2 }
    this.reviews = [...this.reviews.filter((x) => x.id !== r.id), record]
    return record
  }
  async addAttempt(a: NewAttempt) {
    const record = { ...a, id: `a${this.attempts.length}`, updatedAt: 2 }
    this.attempts.push(record)
    return record
  }
  async listAttempts({ from = -Infinity, to = Infinity }: { from?: number; to?: number } = {}) {
    return this.attempts.filter((a) => a.at >= from && a.at < to)
  }
  async getSetting(key: string) {
    return this.settings.get(key)
  }
  minutes(n: number) {
    this.settings.set('dailyMinutes', n)
    return this
  }
}

const first = bundle.tracks[0]
const lessonTitle = (id: string) => bundle.lessons.find((l) => l.id === id)!.title
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? ''

let now = NOW
async function mount(repo: MemoryRepo) {
  document.body.innerHTML = body
  const root = document.getElementById('today')!
  const today = mountToday({ root, content: Promise.resolve(bundle), repo: Promise.resolve(repo), now: () => now })
  await today.onScreen('today')
  const steps = () => [...root.querySelectorAll('.session-step')].map((li) => [text(li.querySelector('.session-step-kind')), text(li.querySelector('.session-step-title'))])
  const go = () => root.querySelector<HTMLAnchorElement>('.session-continue')
  return { root, today, steps, go }
}

beforeEach(() => {
  now = NOW
})

describe('Today (one button)', () => {
  it('shows the day’s count of activities, one Continue button for the first lesson, and the steps ahead', async () => {
    const { root, steps, go } = await mount(new MemoryRepo())
    expect([...root.querySelectorAll('h2')].map(text)).toEqual(['Today’s practice'])
    // 30 minutes a day is four lessons and four drills; counts have no noun.
    expect(text(root.querySelector('.session-minutes'))).toBe('0 of 8 today')
    expect(text(root.querySelector('.session-ring'))).toBe('0 of 8')
    expect(root.querySelector('.session-ring')!.getAttribute('aria-hidden')).toBe('true')
    expect(text(root.querySelector('.session-status'))).toBe('8 to go')
    // One button, and nothing else to start from Today.
    expect(root.querySelectorAll('a')).toHaveLength(1)
    const lesson = first.lessonIds[0]
    expect(go()!.getAttribute('href')).toBe(`#/syllabus/${lesson}`)
    expect(text(go())).toBe('Continue')
    expect(go()!.getAttribute('aria-label')).toBe(`Continue: ${lessonTitle(lesson)}, lesson · ${first.title}`)
    expect(steps()).toEqual([
      ['Learn', lessonTitle(lesson)],
      ['Speed', 'Listening drill'],
      ['Learn', lessonTitle(first.lessonIds[1])],
    ])
  })

  it('warms up with the reviews due', async () => {
    const { steps, go } = await mount(new MemoryRepo([], [NOW - DAY, NOW - DAY, NOW + DAY]))
    expect(go()!.getAttribute('href')).toBe('#/reviews')
    expect(steps()[0]).toEqual(['Reviews', 'Reviews'])
    expect(text(document.querySelector('.session-step-reviews .session-step-detail'))).toBe('Warm-up · 2 cards')
  })

  it('counts today’s finished lessons and drills, and follows the session log', async () => {
    const repo = new MemoryRepo([{ id: first.lessonIds[0], status: 'completed', completedAt: NOW - 3600_000 }])
    // The lesson is done; a drill is next.
    const { root, steps } = await mount(repo)
    expect(text(root.querySelector('.session-minutes'))).toBe('1 of 8 today')
    expect(steps()[0]).toEqual(['Speed', 'Listening drill'])
    // A drill was finished: the next lesson is next.
    repo.settings.set(SESSION_LOG_SETTING, JSON.stringify({ day: dayNumber(NOW), speed: 1, reviews: 0, bonus: 0, video: 0 }))
    const again = await mount(repo)
    expect(text(again.root.querySelector('.session-minutes'))).toBe('2 of 8 today')
    expect(again.steps()[0]).toEqual(['Learn', lessonTitle(first.lessonIds[1])])
  })

  it('offers today’s video and a bonus game once the day’s activities are done', async () => {
    // 15 minutes a day is two lessons and two drills.
    const done = first.lessonIds.slice(0, 2).map((id) => ({ id, status: 'completed' as const, completedAt: NOW - 3600_000 }))
    const repo = new MemoryRepo(done).minutes(15)
    repo.settings.set(SESSION_LOG_SETTING, JSON.stringify({ day: dayNumber(NOW), speed: 2, reviews: 0, bonus: 0, video: 0 }))
    const { root, steps, go } = await mount(repo)
    expect(text(root.querySelector('.session-minutes'))).toBe('4 of 4 today')
    expect(text(root.querySelector('.session-status'))).toBe('Done for today. Keep going if you like.')
    expect(go()!.getAttribute('href')).toBe('#/videos')
    expect(steps().map(([kind]) => kind)).toEqual(['Video', 'Bonus', 'Learn'])
  })

  it('re-renders when shown again and when the app returns to the foreground', async () => {
    const repo = new MemoryRepo()
    const { root, today } = await mount(repo)
    repo.minutes(60)
    await today.onScreen('today')
    expect(text(root.querySelector('.session-minutes'))).toBe('0 of 16 today')
    repo.minutes(45)
    document.dispatchEvent(new Event('visibilitychange'))
    await new Promise((r) => setTimeout(r, 0))
    expect(text(root.querySelector('.session-minutes'))).toBe('0 of 12 today')
  })

  it('says so when the plan can’t load', async () => {
    document.body.innerHTML = body
    const root = document.getElementById('today')!
    const today = mountToday({ root, content: Promise.reject(new Error('offline')), repo: Promise.resolve(new MemoryRepo()) })
    await today.onScreen('today')
    expect(text(root)).toBe('Today’s practice is unavailable right now.')
  })
})
