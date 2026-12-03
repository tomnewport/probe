// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import type { Attempt, NewAttempt, Progress, ReviewSchedule, SettingValue, Writable } from '../learner/repository'
import { FakeWindow } from '../shell/fake-window'
import { setLessonActive } from '../shell/lesson'
import { mountShell } from '../shell/shell'
import type { Minigame } from '../minigames/minigame'
import { mountSpeed } from '../minigames/speed'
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
// The 5-day plan's rows: each day's heading and lines, separated by " | ".
const dayRows = () =>
  [...document.querySelectorAll('#today .today-days > li')].map((li) => [...li.children].map(text).join(' | '))
const setVisibility = (state: DocumentVisibilityState) => {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}
const tab = (name: string) =>
  [...document.querySelectorAll<HTMLAnchorElement>('nav a')].find((a) => a.textContent?.trim() === name)!
const click = (el: HTMLElement) =>
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))

const game = (id: string, title: string): Minigame => ({ id, title, description: `${title} practice.`, start() {} })
const GAMES = [game('weg', 'Weg zur Bühne'), game('dispo', 'Dispo-Uhr')]

function mount(
  repo = new MemoryRepo(),
  {
    url = '/probe/',
    content = Promise.resolve(bundle),
    now = () => NOW,
    games = GAMES as readonly Minigame[],
    random = (() => 0.75) as () => number,
  } = {},
) {
  const win = new FakeWindow(url)
  const today = mountToday({ root: root(), content, repo: Promise.resolve(repo), now, games, random })
  const syllabus = mountSyllabus({ root: document.getElementById('syllabus')!, win, content, repo: Promise.resolve(repo) })
  const speed = mountSpeed({ root: document.getElementById('speed')!, win, content: content as Promise<ContentBundle>, games })
  mountShell(document, win, (screen) => {
    void today.onScreen(screen)
    void syllabus.onScreen(screen)
    void speed.onScreen(screen)
  })
  return { win, repo }
}
const DONE_TODAY = { id: 'ankommen.pfoertner.vocab', status: 'completed' as const, completedAt: NOW - 1000 }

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
    expect(titles).toEqual(['Today’s goal', 'Learn', 'Speed drill', 'Reviews', '5-day plan'])
    expect(cardText('goal')).toBe(
      'Today’s goal 1 of 8 done Learn 7 lessons 0 of 7 Clear due reviews Done Tomorrow: Do 10 listening drills',
    )
    expect(cardText('learn')).toBe('Learn At the stage door Ankommen · Vocabulary Start')
    // With random 0.75, the second of the two drills.
    expect(cardText('speed')).toBe(
      'Speed drill Find the place Hear where the conductor wants to start and tap that bar. Play All drills',
    )
    expect(document.getElementById('today-bonus-title')).toBeNull()
    expect(cardText('reviews')).toBe('Reviews No reviews due.')
    for (const card of root().querySelectorAll('section')) {
      expect(document.getElementById(card.getAttribute('aria-labelledby')!)).not.toBeNull()
    }
    expect(root().querySelector('progress')!.getAttribute('aria-hidden')).toBe('true')
  })

  it('shows a 5-day plan: today and the next four days, from the content and progress', async () => {
    mount()
    await settle()
    expect(dayRows()).toEqual([
      'Today | 7 lessons: At the stage door, Signing in, Reading the Dispo and 4 more',
      'Tomorrow | 10 listening drills',
      // The lessons planned for today and tomorrow are taken as done.
      expect.stringMatching(/^Thursday 3 Dec \| 7 lessons: /),
      'Friday 4 Dec | 10 listening drills',
      expect.stringMatching(/^Saturday 5 Dec \| /),
    ])
    expect(root().querySelectorAll('.today-days h3')).toHaveLength(5)
  })

  it('shows what was done on a recent day, and re-plans from where the learner is after skipping days', async () => {
    // One lesson three days ago, nothing since.
    const repo = new MemoryRepo([{ id: 'ankommen.pfoertner.vocab', status: 'completed', completedAt: NOW - 3 * DAY }])
    repo.listen(3, NOW - 3 * DAY)
    mount(repo)
    await settle()
    const items = [...root().querySelectorAll('.today-days > li')]
    expect(items.map((li) => li.className)).toEqual([
      'today-day today-day-retro',
      ...Array.from({ length: 5 }, () => 'today-day today-day-plan'),
    ])
    expect(dayRows()[0]).toBe('Saturday 28 Nov | Completed At the stage door · 3 answers')
    expect(dayRows()[1]).toMatch(/^Today \| Finish Ankommen: Signing in, /)
    expect(root().textContent).not.toMatch(/missed|behind|overdue/i)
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
    expect(cardText('reviews')).toBe('Reviews 2 reviews due Start')
    expect(cardText('goal')).toContain('0 of 8 done')
    expect(cardText('goal')).toContain('Clear due reviews Not yet')
  })

  it('starts a review session from the Reviews card in one tap, and back returns to Today', async () => {
    const { win } = mount(new MemoryRepo([], [NOW - 1, NOW]))
    await settle()
    const start = document.getElementById('today-reviews-title')!.closest('section')!.querySelector('a')!
    expect(start.getAttribute('href')).toBe('#/reviews')
    expect(start.getAttribute('aria-label')).toBe('Start: 2 reviews')
    win.followHash('#/reviews')
    await settle()
    expect(document.querySelector<HTMLElement>('section[data-screen="reviews"]')!.hidden).toBe(false)
    win.history.back()
    await settle()
    expect(document.querySelector<HTMLElement>('section[data-screen="today"]')!.hidden).toBe(false)
  })

  it('says how many a session asks when more reviews are due than it takes', async () => {
    mount(new MemoryRepo([], Array.from({ length: 25 }, (_, i) => NOW - i)))
    await settle()
    expect(cardText('reviews')).toBe('Reviews 25 reviews due A session asks the 20 most overdue. Start')
  })

  it('marks the goal reached when a lesson was completed today and no reviews are due', async () => {
    mount(new MemoryRepo([{ id: 'ankommen.pfoertner.vocab', status: 'completed', completedAt: NOW - 1000 }]).minutes(5))
    await settle()
    expect(cardText('goal')).toBe(
      'Today’s goal Goal reached Learn 1 lesson Done Clear due reviews Done Tomorrow: Do 1 listening drill',
    )
    expect(cardText('learn')).toBe('Learn Signing in Ankommen · Conversation Start')
  })

  it('offers a random bonus game once the goal is reached, and keeps it for the day', async () => {
    let now = NOW
    let r = 0.75
    const { repo } = mount(new MemoryRepo([DONE_TODAY]).minutes(5), { now: () => now, random: () => r })
    await settle()
    const titles = [...root().querySelectorAll('.today-card h2')].map((h) => h.textContent)
    expect(titles).toEqual(['Today’s goal', 'Bonus game', 'Learn', 'Speed drill', 'Reviews', '5-day plan'])
    expect(cardText('bonus')).toBe('Bonus game Dispo-Uhr Dispo-Uhr practice. Play')
    const play = document.getElementById('today-bonus-title')!.closest('section')!.querySelector('a')!
    expect(play.getAttribute('href')).toBe('#/speed/dispo')
    expect(play.getAttribute('aria-label')).toBe('Play: Dispo-Uhr')

    // The same game on every visit that day, whatever the random source says.
    r = 0
    setVisibility('hidden')
    setVisibility('visible')
    await settle()
    expect(cardText('bonus')).toContain('Dispo-Uhr')

    // A new pick the next day in the same running app (left open overnight),
    // once that day's goal (a listening day: one drill of 10 answers) is reached.
    repo.listen(10, NOW + DAY - 1000)
    setVisibility('hidden')
    now = NOW + DAY
    setVisibility('visible')
    await settle()
    expect(cardText('goal')).toContain('Goal reached')
    expect(cardText('bonus')).toContain('Weg zur Bühne')
  })

  it('keeps the day’s bonus game across a reload by default, with nothing stored', async () => {
    const pick = async (at: number) => {
      document.body.innerHTML = body
      const today = mountToday({
        root: root(),
        content: Promise.resolve(bundle as SyllabusContent),
        // Reach the goal on lessons days and listening days alike.
        repo: Promise.resolve(new MemoryRepo([{ ...DONE_TODAY, completedAt: at - 1000 }]).minutes(5).listen(10, at - 1000)),
        now: () => at,
        games: GAMES,
      })
      await today.onScreen('today')
      return cardText('bonus')
    }
    // Two launches on the same day, hours apart, pick the same game.
    const first = await pick(NOW)
    expect(first).toMatch(/^Bonus game /)
    expect(await pick(NOW + 3 * 3600 * 1000)).toBe(first)
    // Over a few weeks, the pick varies from day to day.
    const picks = new Set<string | undefined>()
    for (let d = 1; d <= 21; d++) picks.add(await pick(NOW + d * DAY))
    expect(picks.size).toBe(GAMES.length)
  })

  it('offers the day’s Speed drill in one tap, the same one all day by default', async () => {
    const pick = async (at: number) => {
      document.body.innerHTML = body
      const today = mountToday({
        root: root(),
        content: Promise.resolve(bundle),
        repo: Promise.resolve(new MemoryRepo()),
        now: () => at,
      })
      await today.onScreen('today')
      const play = document.getElementById('today-speed-title')!.closest('section')!.querySelector('a')!
      expect(text(play)).toBe('Play')
      return [play.getAttribute('href'), play.getAttribute('aria-label')].join(' ')
    }
    const first = await pick(NOW)
    expect(['#/speed/listening Play: Listening drill', '#/speed/find-the-place Play: Find the place']).toContain(first)
    expect(await pick(NOW + 3 * 3600 * 1000)).toBe(first)
    // Over a few weeks, the pick varies from day to day.
    const picks = new Set<string>()
    for (let d = 1; d <= 21; d++) picks.add(await pick(NOW + d * DAY))
    expect(picks.size).toBe(2)
  })

  it('opens the day’s Speed drill from Today', async () => {
    const { win } = mount(new MemoryRepo(), { random: () => 0 })
    await settle()
    const play = document.getElementById('today-speed-title')!.closest('section')!.querySelector('a')!
    expect(play.getAttribute('href')).toBe('#/speed/listening')
    win.followHash('#/speed/listening')
    await settle()
    const speed = document.querySelector<HTMLElement>('section[data-screen="speed"]')!
    expect(speed.hidden).toBe(false)
    expect(speed.querySelector('h2')!.textContent).toBe('Listening drill')
    expect(speed.querySelector('.listening-drill')).not.toBeNull()
  })

  it('says so when no drill can be played', async () => {
    // A whole bundle with nothing a drill can use: no phrases, no lines, no scores.
    mount(new MemoryRepo(), { content: Promise.resolve({ ...bundle, vocab: [], lines: [], scores: [] }) })
    await settle()
    expect(cardText('speed')).toBe('Speed drill No drills yet. All drills')
  })

  it('offers no bonus game when there are no games', async () => {
    mount(new MemoryRepo([DONE_TODAY]).minutes(5), { games: [] })
    await settle()
    expect(cardText('goal')).toContain('Goal reached')
    expect(document.getElementById('today-bonus-title')).toBeNull()
  })

  it('opens the bonus game in one tap, and any game from the Speed screen', async () => {
    const { win } = mount(new MemoryRepo([DONE_TODAY]).minutes(5))
    await settle()
    win.followHash('#/speed/dispo')
    await settle()
    const speed = document.querySelector<HTMLElement>('section[data-screen="speed"]')!
    expect(speed.hidden).toBe(false)
    expect(speed.querySelector('h2')!.textContent).toBe('Dispo-Uhr')
    win.history.back()
    await settle()
    expect(win.location.hash).toBe('')

    const games = [...root().querySelectorAll<HTMLAnchorElement>('a')].find((a) => text(a) === 'All drills')!
    expect(games.getAttribute('href')).toBe('#/speed')
    expect(games.getAttribute('aria-label')).toBe('All drills: every drill and bonus game')
    win.followHash('#/speed')
    await settle()
    expect([...speed.querySelectorAll('ul[aria-label="Games"] .minigame-play')].map((a) => a.getAttribute('aria-label'))).toEqual([
      'Play: Weg zur Bühne',
      'Play: Dispo-Uhr',
    ])
    win.history.back()
    await settle()
    expect(document.querySelector<HTMLElement>('section[data-screen="today"]')!.hidden).toBe(false)
  })

  it('does not count a lesson completed on an earlier day, and offers to finish a module that is close', async () => {
    mount(new MemoryRepo([{ id: 'ankommen.pfoertner.vocab', status: 'completed', completedAt: NOW - DAY }]))
    await settle()
    expect(cardText('goal')).toBe(
      'Today’s goal 1 of 7 done Finish Ankommen 0 of 6 Clear due reviews Done Tomorrow: Do 10 listening drills',
    )
  })

  it('sizes the goal to the daily minutes setting', async () => {
    mount(new MemoryRepo().minutes(60))
    await settle()
    // 60 minutes is 15 lessons, capped at the number the bundle has; listening shows the full sizing.
    const lessons = Math.min(15, bundle.lessons.length)
    expect(cardText('goal')).toContain(`Learn ${lessons} lessons 0 of ${lessons}`)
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
    expect(document.getElementById('today-learn-title')!.closest('section')!.querySelector('.today-action')).toBeNull()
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
    expect(cardText('reviews')).toBe('Reviews 1 review due Start')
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
