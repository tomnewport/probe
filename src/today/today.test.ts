// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import type { Attempt, Progress, ReviewSchedule, SettingValue, Writable } from '../learner/repository'
import { FakeWindow } from '../shell/fake-window'
import { setLessonActive } from '../shell/lesson'
import { mountShell } from '../shell/shell'
import { mountSyllabus, type SyllabusContent } from '../syllabus/syllabus'
import { mountToday, type TodayRepository } from './today'

// Test against the real markup in index.html and the real content bundle.
const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '')
const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../content/bundle.json'), 'utf8')) as ContentBundle

// Noon on 1 Dec 2026, a lessons day (the day after is a listening day).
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
  async listDueReviews(now: number) {
    return this.reviews.filter((r) => r.due <= now)
  }
  async listAttempts({ from = -Infinity, to = Infinity }: { from?: number; to?: number } = {}) {
    return this.attempts.filter((a) => a.at >= from && a.at < to)
  }
  async getSetting(key: string) {
    return this.settings.get(key)
  }
  /** Daily minutes of 5 make each goal a single lesson or drill. */
  minutes(n: number) {
    this.settings.set('dailyMinutes', n)
    return this
  }
  listen(count: number, at: number) {
    for (let i = 0; i < count; i++) {
      this.attempts.push({ id: `a${this.attempts.length}`, itemId: 'x', exerciseType: 'listening', correct: true, responseMs: 900, at, updatedAt: 1 })
    }
    return this
  }
}

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}
const root = () => document.getElementById('today')!
const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ').trim()
// A card's text, one part per block (heading, paragraph, list item, action), space separated.
const blocks = (el: Element): string[] =>
  el.tagName === 'UL' ? [...el.children].flatMap(blocks) : [text(el) ?? ''].filter((t) => t !== '')
const cardText = (id: string) =>
  [...document.getElementById(`today-${id}-title`)!.closest('section')!.children].flatMap(blocks).join(' ')
const setVisibility = (state: DocumentVisibilityState) => {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}
const tab = (name: string) =>
  [...document.querySelectorAll<HTMLAnchorElement>('nav a')].find((a) => a.textContent?.trim() === name)!
const click = (el: HTMLElement) =>
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))

function mount(
  repo = new MemoryRepo(),
  { url = '/probe/', content = Promise.resolve(bundle as SyllabusContent), now = () => NOW } = {},
) {
  const win = new FakeWindow(url)
  const today = mountToday({ root: root(), content, repo: Promise.resolve(repo), now })
  const syllabus = mountSyllabus({ root: document.getElementById('syllabus')!, win, content, repo: Promise.resolve(repo) })
  mountShell(document, win, (screen) => {
    void today.onScreen(screen)
    void syllabus.onScreen(screen)
  })
  return { win, repo }
}

describe('Today screen', () => {
  beforeEach(() => {
    document.body.innerHTML = body
  })
  afterEach(() => {
    setLessonActive(false)
    setVisibility('visible')
  })

  it('shows the goal, the next Learn lesson, a Speed drill and the reviews due', async () => {
    mount()
    await settle()
    const titles = [...root().querySelectorAll('.today-card h2')].map((h) => h.textContent)
    expect(titles).toEqual(['Today’s goal', 'Learn', 'Speed drill', 'Reviews'])
    expect(cardText('goal')).toBe(
      'Today’s goal 1 of 8 done Learn 7 lessons 0 of 7 Clear due reviews Done Tomorrow: Do 10 listening drills',
    )
    expect(cardText('learn')).toBe('Learn At the stage door Ankommen · Vocabulary Start')
    expect(cardText('speed')).toBe('Speed drill Speed drills are coming.')
    expect(cardText('reviews')).toBe('Reviews No reviews due.')
    for (const card of root().querySelectorAll('section')) {
      expect(document.getElementById(card.getAttribute('aria-labelledby')!)).not.toBeNull()
    }
    expect(root().querySelector('progress')!.getAttribute('aria-hidden')).toBe('true')
  })

  it('names the Learn link with its visible label, then the lesson', async () => {
    mount()
    await settle()
    const action = root().querySelector<HTMLAnchorElement>('.today-action')!
    expect(text(action)).toBe('Start')
    expect(action.getAttribute('aria-label')).toBe('Start: At the stage door')
  })

  it('counts the reviews due now and keeps them in the goal', async () => {
    mount(new MemoryRepo([], [NOW - 1, NOW, NOW + 1]))
    await settle()
    expect(cardText('reviews')).toBe('Reviews 2 reviews due Review sessions are coming.')
    expect(cardText('goal')).toContain('0 of 8 done')
    expect(cardText('goal')).toContain('Clear due reviews Not yet')
  })

  it('marks the goal reached when a lesson was completed today and no reviews are due', async () => {
    mount(new MemoryRepo([{ id: 'ankommen.pfoertner.vocab', status: 'completed', completedAt: NOW - 1000 }]).minutes(5))
    await settle()
    expect(cardText('goal')).toBe(
      'Today’s goal Goal reached Learn 1 lesson Done Clear due reviews Done Tomorrow: Do 1 listening drill',
    )
    expect(cardText('learn')).toBe('Learn Signing in Ankommen · Conversation Start')
  })

  it('does not count a lesson completed on an earlier day, and offers to finish a module that is close', async () => {
    mount(new MemoryRepo([{ id: 'ankommen.pfoertner.vocab', status: 'completed', completedAt: NOW - DAY }]))
    await settle()
    expect(cardText('goal')).toBe(
      'Today’s goal 1 of 8 done Finish Ankommen 0 of 7 Clear due reviews Done Tomorrow: Do 10 listening drills',
    )
  })

  it('sizes the goal to the daily minutes setting', async () => {
    mount(new MemoryRepo().minutes(60))
    await settle()
    // 60 minutes is 15 lessons, capped at the 12 the bundle has; listening shows the full sizing.
    expect(cardText('goal')).toContain('Learn 12 lessons 0 of 12')
    expect(cardText('goal')).toContain('Tomorrow: Do 20 listening drills')
  })

  it('counts listening drills done today on a listening day', async () => {
    const repo = new MemoryRepo().listen(25, NOW + DAY - 1000).listen(30, NOW)
    mount(repo, { now: () => NOW + DAY })
    await settle()
    // 25 answers today make 2 whole drills; yesterday's don't count.
    expect(cardText('goal')).toBe(
      'Today’s goal 3 of 11 done Do 10 listening drills 2 of 10 Clear due reviews Done Tomorrow: Learn 7 lessons',
    )
  })

  it('offers to continue a lesson in progress, and says when every lesson is done', async () => {
    const repo = new MemoryRepo([{ id: 'ankommen.pfoertner.vocab', status: 'started' }])
    mount(repo)
    await settle()
    expect(root().querySelector('.today-action')!.getAttribute('aria-label')).toBe('Continue: At the stage door')

    document.body.innerHTML = body
    mount(
      new MemoryRepo(bundle.lessons.map((l) => ({ id: l.id, status: 'completed' as const, completedAt: 1 }))),
    )
    await settle()
    expect(cardText('learn')).toBe('Learn You’ve done every lesson in the course.')
    expect(root().querySelector('.today-action')).toBeNull()
  })

  it('starts the Learn lesson in one tap, and back returns to Today', async () => {
    const { win, repo } = mount()
    await settle()
    const action = root().querySelector<HTMLAnchorElement>('.today-action')!
    expect(action.getAttribute('href')).toBe('#/syllabus/ankommen.pfoertner.vocab')
    win.followHash(action.getAttribute('href')!)
    await settle()
    const lesson = document.querySelector<HTMLElement>('section[data-screen="syllabus"]')!
    expect(lesson.hidden).toBe(false)
    expect(lesson.querySelector('#syllabus h2')!.textContent).toBe('At the stage door')
    expect(repo.progress.get('ankommen.pfoertner.vocab')?.status).toBe('started')

    win.history.back()
    await settle()
    expect(win.location.hash).toBe('')
    expect(document.querySelector<HTMLElement>('section[data-screen="today"]')!.hidden).toBe(false)
    // Re-rendered on return: the lesson is now in progress.
    expect(root().querySelector('.today-action')!.getAttribute('aria-label')).toBe('Continue: At the stage door')
  })

  it('re-renders when the Today tab is shown again', async () => {
    const { repo } = mount()
    await settle()
    click(tab('Progress'))
    await settle()
    repo.reviews.push({ id: 'late', due: NOW, reps: 1, lapses: 0, params: {}, updatedAt: 1 })
    click(tab('Today'))
    await settle()
    expect(cardText('reviews')).toContain('1 review due')
  })

  it('re-renders for the new day when the app is resumed on Today', async () => {
    let now = NOW
    const repo = new MemoryRepo([{ id: 'ankommen.pfoertner.vocab', status: 'completed', completedAt: NOW - 1000 }], [NOW + DAY / 2]).minutes(5)
    mount(repo, { now: () => now })
    await settle()
    expect(cardText('goal')).toContain('Goal reached')
    expect(cardText('reviews')).toBe('Reviews No reviews due.')

    // Backgrounded overnight, then resumed next morning.
    setVisibility('hidden')
    now = NOW + DAY
    setVisibility('visible')
    await settle()
    expect(cardText('goal')).toBe(
      'Today’s goal 0 of 2 done Do 1 listening drill Not yet Clear due reviews Not yet Tomorrow: Learn 1 lesson',
    )
    expect(cardText('reviews')).toBe('Reviews 1 review due Review sessions are coming.')
  })

  it('does not re-render on resume while another screen is showing', async () => {
    const repo = new MemoryRepo()
    mount(repo)
    await settle()
    click(tab('Progress'))
    await settle()
    repo.reviews.push({ id: 'late', due: NOW, reps: 1, lapses: 0, params: {}, updatedAt: 1 })
    setVisibility('hidden')
    setVisibility('visible')
    await settle()
    expect(cardText('reviews')).toBe('Reviews No reviews due.')
  })

  it('says so when the content cannot be loaded', async () => {
    const content = Promise.reject(new Error('offline'))
    content.catch(() => {})
    mount(new MemoryRepo(), { content })
    await settle()
    expect(text(root())).toBe('Today’s plan is unavailable right now.')
  })
})
