// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import { openLearnerRepository } from '../learner/idb'
import type { LearnerRepository } from '../learner/repository'
import { DAY_MS } from '../learner/scheduler'
import type { Recorder } from '../learn/conversation'
import { deEnAnswers } from '../learn/vocab-answers'
import { FakeWindow } from '../shell/fake-window'
import { isLessonActive, setLessonActive, isSessionShown, lessonProgress } from '../shell/lesson'
import { mountShell } from '../shell/shell'
import { mountToday } from '../today/today'
import { mountReviews } from './reviews'

// The real markup in index.html and the real content bundle.
const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '')
const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../content/bundle.json'), 'utf8')) as ContentBundle
const NOW = new Date(2026, 11, 2, 9).getTime()

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0))
}
const item = (id: string) => bundle.vocab.find((v) => v.id === id)!
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim()

describe('Reviews screen', () => {
  let repo: LearnerRepository
  let n = 0
  const root = () => document.getElementById('reviews')!
  const screen = () => document.querySelector<HTMLElement>('section[data-screen="reviews"]')!
  const input = () => root().querySelector('input') as HTMLInputElement | null
  const type = (value: string) => {
    const field = input()!
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const schedule = (id: string, ago: number) =>
    repo.putReview({ id, due: NOW - ago, lastReviewedAt: NOW - ago - DAY_MS, reps: 1, lapses: 0, params: { ease: 2.5, intervalDays: 1 } })

  beforeEach(async () => {
    document.body.innerHTML = body
    repo = await openLearnerRepository({ factory: new IDBFactory(), now: () => NOW, newId: () => `id-${++n}` })
  })
  afterEach(() => setLessonActive(false))

  function mount(url = '/probe/', cap?: number, recorder?: Recorder) {
    const win = new FakeWindow(url)
    const content = Promise.resolve(bundle)
    const today = mountToday({ root: document.getElementById('today')!, content, repo: Promise.resolve(repo), now: () => NOW })
    const reviews = mountReviews({ root: root(), content, repo: Promise.resolve(repo), now: () => NOW, cap, recorder, playPrompt: () => Promise.resolve() })
    mountShell(document, win, (s) => {
      void today.onScreen(s)
      void reviews.onScreen(s)
    })
    return win
  }

  it('runs the due cards, then shows how many were reviewed and today’s session with Continue', async () => {
    await schedule('vocab.pfoertner:de-en', DAY_MS)
    const win = mount()
    await settle()
    // Reviews are the session's warm-up: Today's Continue opens them.
    const start = document.querySelector<HTMLAnchorElement>('#today .session-continue')!
    expect(start.getAttribute('href')).toBe('#/reviews')
    win.followHash(start.getAttribute('href')!)
    await settle()
    expect(screen().hidden).toBe(false)
    expect(text(root().querySelector('.reviews-intro'))).toBe('1 card to review.')
    expect(isLessonActive()).toBe(true)
    // The card asks for typing, so its field keeps focus (the keyboard is up straight away).
    expect(document.activeElement).toBe(root().querySelector('input'))

    type(deEnAnswers(item('vocab.pfoertner'))[0])
    root().querySelector<HTMLButtonElement>('.flashcards-continue')!.click()
    await settle()
    const heading = root().querySelector('h2')!
    expect(heading.textContent).toBe('Reviews complete')
    expect(document.activeElement).toBe(heading)
    expect(text(root().querySelector('.reviews-count'))).toBe('1 card reviewed')
    // The warm-up is done, so Continue offers the first lesson.
    const next = root().querySelector<HTMLAnchorElement>('.session-end-actions .session-continue')!
    const first = bundle.tracks[0].lessonIds[0]
    expect([next.textContent, next.getAttribute('href')]).toEqual(['Continue', `#/syllabus/${first}`])
    expect(root().querySelector('.session-end-again')).toBeNull()
    expect([...root().querySelectorAll('a')]).toEqual([next])
    expect(isLessonActive()).toBe(false)
    // The summary keeps the session screen until the learner leaves it.
    expect(isSessionShown()).toBe(true)
    expect(JSON.parse(String(await repo.getSetting('sessionLog')))).toMatchObject({ reviews: 1 })

    // Back on Today, the session has moved on too.
    win.history.back()
    await settle()
    expect(document.querySelector('#today .session-continue')!.getAttribute('href')).toBe(`#/syllabus/${first}`)
  })

  it('says how many are still due after a capped session, and offers another', async () => {
    await schedule('vocab.pfoertner:de-en', 2 * DAY_MS)
    await schedule('vocab.probe:de-en', DAY_MS)
    mount('/probe/#/reviews', 1)
    await settle()
    expect(text(root().querySelector('.reviews-intro'))).toBe('1 card to review.')
    type(deEnAnswers(item('vocab.pfoertner'))[0])
    root().querySelector<HTMLButtonElement>('.flashcards-continue')!.click()
    await settle()
    expect(text(root().querySelector('.reviews-count'))).toBe('1 card reviewed · 1 more due')
    expect(root().querySelector('.session-end-actions .session-continue')).not.toBeNull()
    ;[...root().querySelectorAll('button')].find((b) => b.textContent === 'Review more')!.click()
    await settle()
    expect(text(root().querySelector('.flashcards-prompt'))).toBe(`${item('vocab.probe').article} ${item('vocab.probe').de}`)
  })

  it('stops the microphone when the learner leaves mid-recording', async () => {
    const node = bundle.conversations[0]
    await schedule(node.id, DAY_MS)
    let recording = false
    const recorder: Recorder = {
      start: async () => {
        recording = true
      },
      stop: async () => {
        recording = false
        return new Blob()
      },
    }
    const win = mount('/probe/', undefined, recorder)
    await settle()
    win.followHash('#/reviews')
    await settle()
    expect(root().querySelector('.conversation-prompt')?.textContent).toBe(node.prompt)
    root().querySelector<HTMLButtonElement>('.conversation-record')!.click()
    await settle()
    expect(recording).toBe(true)

    win.history.back()
    await settle()
    expect(screen().hidden).toBe(true)
    expect(recording).toBe(false)
  })

  it('says so when nothing is due', async () => {
    mount('/probe/#/reviews')
    await settle()
    expect([...root().children].map(text)).toEqual(['No reviews due.', 'Back to Today'])
    expect(isLessonActive()).toBe(false)
  })

  it('resumes progress and the original review total after Back before pressing Continue', async () => {
    await schedule('vocab.pfoertner:de-en', 2 * DAY_MS)
    await schedule('vocab.probe:de-en', DAY_MS)
    const win = mount('/probe/#/reviews')
    await settle()
    type(deEnAnswers(item('vocab.pfoertner'))[0])
    win.history.back()
    await settle()
    expect(isLessonActive()).toBe(false)
    expect((await repo.listDueReviews(NOW)).map((r) => r.id)).toEqual(['vocab.probe:de-en'])
    win.followHash('#/reviews')
    await settle()
    expect(lessonProgress()).toEqual({ done: 1, total: 2 })
    expect(text(root().querySelector('.reviews-intro'))).toBe('2 cards to review.')
    expect(root().querySelector('[data-report-card-id]')?.getAttribute('data-report-card-id')).toBe('vocab.probe:de-en')
    type(deEnAnswers(item('vocab.probe'))[0])
    root().querySelector<HTMLButtonElement>('.flashcards-continue')!.click()
    await settle()
    expect(text(root().querySelector('.reviews-count'))).toBe('2 cards reviewed')
  })

  it('retains the requeued order of a missed card after leaving', async () => {
    await schedule('vocab.pfoertner:de-en', 2 * DAY_MS)
    await schedule('vocab.probe:de-en', DAY_MS)
    const win = mount('/probe/#/reviews')
    await settle()
    root().querySelector<HTMLButtonElement>('.typed-answer-dont-know')!.click()
    win.history.back()
    win.followHash('#/reviews')
    await settle()
    expect(lessonProgress()).toEqual({ done: 0, total: 2 })
    expect(root().querySelector('[data-report-card-id]')?.getAttribute('data-report-card-id')).toBe('vocab.probe:de-en')
    expect((await repo.listAttempts()).map((attempt) => attempt.correct)).toEqual([false])
  })
})
