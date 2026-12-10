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
import { isLessonActive, setLessonActive } from '../shell/lesson'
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
    const today = mountToday({ root: document.getElementById('today')!, content, repo: Promise.resolve(repo), now: () => NOW, random: () => 0 })
    const reviews = mountReviews({ root: root(), content, repo: Promise.resolve(repo), now: () => NOW, cap, recorder, playPrompt: () => Promise.resolve() })
    mountShell(document, win, (s) => {
      void today.onScreen(s)
      void reviews.onScreen(s)
    })
    return win
  }

  it('runs the due cards, then shows how many were reviewed and the goal’s reviews line done, with a link to Today', async () => {
    await schedule('vocab.pfoertner:de-en', DAY_MS)
    const win = mount()
    await settle()
    const start = document.getElementById('today-reviews-title')!.closest('section')!.querySelector('a')!
    win.followHash(start.getAttribute('href')!)
    await settle()
    expect(screen().hidden).toBe(false)
    expect(text(root().querySelector('.reviews-intro'))).toBe('1 card to review.')
    expect(isLessonActive()).toBe(true)
    // Arriving from Today puts focus on the screen's heading, then the field is a Tab away.
    expect(document.activeElement).toBe(screen().querySelector('h1'))

    type(deEnAnswers(item('vocab.pfoertner'))[0])
    await settle()
    const heading = root().querySelector('h2')!
    expect(heading.textContent).toBe('Reviews complete')
    expect(document.activeElement).toBe(heading)
    expect(text(root().querySelector('.reviews-count'))).toBe('You reviewed 1 card.')
    const goal = root().querySelector('section[aria-labelledby="reviews-goal-title"]')!
    expect(text(goal.querySelector('h3'))).toBe('Today’s goal')
    expect([...goal.querySelectorAll('li')].map(text)).toContain('Clear due reviews Done')
    // #175: the reviews are done but the day's listening isn't, so the goal offers that next.
    const next = goal.querySelector<HTMLAnchorElement>('.goal-next-action')!
    expect([next.textContent, next.getAttribute('href')]).toEqual(['Start listening drill', '#/speed/listening'])
    expect(root().querySelector('.reviews-more')).toBeNull()
    const back = [...root().querySelectorAll('a')].find((a) => a.textContent === 'Back to Today')!
    expect(back.getAttribute('href')).toBe('#/')
    expect(isLessonActive()).toBe(false)

    // Today's goal counts the reviews cleared.
    win.history.back()
    await settle()
    expect(text(document.getElementById('today-reviews-title')!.closest('article')!.querySelector('.today-post-caption p'))).toBe('No reviews due.')
    expect(text(document.getElementById('today-goal-title')!.closest('section'))).toContain('Clear due reviews Done')
  })

  it('says how many are still due after a capped session, and offers another', async () => {
    await schedule('vocab.pfoertner:de-en', 2 * DAY_MS)
    await schedule('vocab.probe:de-en', DAY_MS)
    mount('/probe/#/reviews', 1)
    await settle()
    expect(text(root().querySelector('.reviews-intro'))).toBe('1 card to review.')
    type(deEnAnswers(item('vocab.pfoertner'))[0])
    await settle()
    expect(text(root().querySelector('.reviews-more'))).toBe('1 more review due.')
    const goal = root().querySelector('section[aria-labelledby="reviews-goal-title"]')!
    expect([...goal.querySelectorAll('li')].map(text)).toContain('Clear due reviews Not yet')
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

  it('keeps answers given before leaving, and starts again from what is still due', async () => {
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
    expect(text(root().querySelector('.reviews-intro'))).toBe('1 card to review.')
  })
})
