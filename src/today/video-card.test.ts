// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContentBundle } from '../content/schema'
import { DAILY_VIDEO_KEY } from '../video-feed/daily'
import { feed, memoryRepo, post } from '../video-feed/fixtures.test-support'
import type { VideoFeed } from '../video-feed/model'
import { likePost, readPostState, writePostState } from '../video-feed/state'
import { mountToday, type Today } from './today'
import type { VideoCardOptions } from './video-card'

const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '')
const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../content/bundle.json'), 'utf8')) as ContentBundle

const NOW = new Date(2026, 11, 4, 12).getTime()
const DAY = 24 * 3600 * 1000
const settle = () => vi.advanceTimersByTimeAsync(25)
const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ').trim() ?? ''

type Storage = ReturnType<typeof memoryRepo>
const todays: Today[] = []

async function mount(storage: Storage = memoryRepo(), video: Partial<VideoCardOptions> = {}) {
  document.body.innerHTML = body
  const root = document.getElementById('today')!
  const today = mountToday({
    root,
    content: Promise.resolve(bundle),
    repo: Promise.resolve({
      listProgress: async () => [],
      listDueReviews: async () => [],
      listAttempts: async () => [],
      getSetting: storage.repo.getSetting,
    }),
    now: () => Date.now(),
    games: [],
    random: () => 0,
    video: {
      repo: Promise.resolve(storage.repo),
      loadFeed: async () => feed,
      random: () => 0,
      answerMs: 1000,
      cooldownMs: 60_000,
      playerOptions: { resolveUrl: async (url) => url, cacheVideo: async () => true },
      ...video,
    },
  })
  todays.push(today)
  await today.onScreen('today')
  await settle()
  const card = () => document.getElementById('today-video-title')?.closest('article') ?? null
  const button = (label: string) =>
    [...card()!.querySelectorAll('button')].find((b) => b.textContent === label || b.getAttribute('aria-label') === label)
  const watch = async () => {
    button(`Watch post by @${post.username}`)!.click()
    await settle()
    card()!.querySelector('video')!.dispatchEvent(new Event('ended'))
    await settle()
  }
  const answer = async (index: number) => {
    // The answer window opens on the frame after the choices are shown.
    const choice = () => card()!.querySelectorAll<HTMLButtonElement>('.video-choices button')[index]
    for (let i = 0; i < 20 && choice().disabled; i++) await vi.advanceTimersByTimeAsync(5)
    choice().click()
    await settle()
  }
  const right = async () => {
    await answer(post.questions[0].answerIndex)
    await answer(post.questions[1].answerIndex)
  }
  const show = async (screen: Parameters<Today['onScreen']>[0] = 'today') => {
    await today.onScreen(screen)
    await settle()
  }
  return { ...storage, today, root, card, button, watch, answer, right, show }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
})
afterEach(async () => {
  for (const today of todays) await today.onScreen('speed')
  todays.length = 0
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Today’s Video card (#161)', () => {
  it('comes straight after Learn, fronted by the post’s character, with the square post and its German caption', async () => {
    const t = await mount()
    expect([...t.root.querySelectorAll('h2')].map((h) => h.textContent)).toEqual([
      'Today’s goal', 'Learn', 'Video', 'Reviews', 'Speed drill', '5-day plan',
    ])
    const card = t.card()!
    expect(text(card.querySelector('.today-post-handle')!)).toBe('@nico')
    expect(card.querySelector('.today-post-avatar')).not.toBeNull()
    const caption = card.querySelector<HTMLElement>('.today-video-caption')!
    expect([caption.textContent, caption.lang]).toEqual([post.caption, 'de'])
    expect(card.querySelector('.today-video-media .video-watch')!.getAttribute('aria-label')).toBe('Watch post by @nico')
    expect(card.querySelector('a')!.getAttribute('href')).toBe('#/videos')
    expect(text(card.querySelector('a')!)).toBe('Liked videos')
    // The daily goal and the 5-day plan don't count it.
    expect(text(t.root.querySelector('.today-goal-parts')!)).not.toMatch(/video/i)
  })

  it('plays inline with timed questions one at a time, and likes the post when both are right', async () => {
    const t = await mount()
    await t.watch()
    expect(t.card()!.querySelectorAll('.video-choices')).toHaveLength(1)
    expect(text(t.card()!.querySelector('.video-question-timer')!)).toBe('1 s left')
    await t.answer(post.questions[0].answerIndex)
    // The authored answer is never revealed: no marking, straight on to the second question.
    expect(text(t.card()!.querySelector('.video-quiz h4')!)).toBe(`Question 2 of 2: ${post.questions[1].prompt}`)
    expect(t.card()!.querySelector('[aria-pressed], .correct, .wrong')).toBeNull()
    await t.answer(post.questions[1].answerIndex)
    const note = t.card()!.querySelector<HTMLElement>('.video-post-notice')!
    expect(text(note)).toBe('Liked!')
    expect(document.activeElement).toBe(note)
    expect(t.card()!.querySelector('video')).toBeNull()
    expect(t.card()!.querySelector('a[href="#/videos"]')).not.toBeNull()
    expect((await readPostState(t.repo, post.id)).likedAt).toBeGreaterThan(NOW)
    expect(t.attempts.map(({ itemId, exerciseType, correct, answer }) => ({ itemId, exerciseType, correct, answer }))).toEqual([
      { itemId: 'feed-pilot-01#q1', exerciseType: 'video-feed-listening', correct: true, answer: 'To the door' },
      { itemId: 'feed-pilot-01#q2', exerciseType: 'video-feed-listening', correct: true, answer: 'The chair' },
    ])
    // Still liked after Today re-renders, and after a reload.
    await t.show()
    expect(text(t.card()!.querySelector('.video-post-notice')!)).toBe('Liked!')
    const reloaded = await mount(t)
    expect(text(reloaded.card()!.querySelector('.video-post-notice')!)).toBe('Liked!')
    expect(reloaded.card()!.dataset.postId).toBe(post.id)
  })

  it('defers a wrong or timed-out post, and keeps saying so for the rest of the day', async () => {
    const t = await mount()
    await t.watch()
    await vi.advanceTimersByTimeAsync(1100)
    await t.answer(post.questions[1].answerIndex)
    expect(t.attempts.map((a) => [a.correct, a.answer])).toEqual([[false, 'timeout'], [true, 'The chair']])
    const message = 'No like this time. This post will return later.'
    expect(text(t.card()!.querySelector('.video-post-notice')!)).toBe(message)
    const state = await readPostState(t.repo, post.id)
    expect(state.likedAt).toBeUndefined()
    expect(state.availableAt).toBeGreaterThan(Date.now())
    // After the cooldown, still the same post and the same message: no second post today.
    await vi.advanceTimersByTimeAsync(120_000)
    await t.show()
    expect(t.card()!.dataset.postId).toBe(post.id)
    expect(text(t.card()!.querySelector('.video-post-notice')!)).toBe(message)
    expect(t.card()!.querySelector('.video-watch')).toBeNull()
    const reloaded = await mount(t)
    expect(text(reloaded.card()!.querySelector('.video-post-notice')!)).toBe(message)
    // The text never gives away the answers.
    expect(text(reloaded.card()!)).not.toContain('To the door')
  })

  it('keeps the day’s post after a reload, and offers a different one the next day', async () => {
    const t = await mount(memoryRepo(), { random: undefined })
    const first = t.card()!.dataset.postId
    expect(JSON.parse(String(t.settings.get(DAILY_VIDEO_KEY)))).toMatchObject({ postId: first })
    // The date-seeded pick is the same after a reload, even with the stored pick gone.
    t.settings.delete(DAILY_VIDEO_KEY)
    expect((await mount(t, { random: undefined })).card()!.dataset.postId).toBe(first)

    const liked = await mount()
    await liked.watch()
    await liked.right()
    vi.setSystemTime(NOW + DAY)
    await liked.show()
    expect(liked.card()!.dataset.postId).toBe('feed-post-02')
    expect(text(liked.card()!.querySelector('.today-post-handle')!)).toBe('@mira')
    expect(liked.card()!.querySelector('.video-watch')).not.toBeNull()
  })

  it('stops playback when the learner leaves Today mid-post, keeping the reservation', async () => {
    const t = await mount()
    await t.watch()
    const video = t.card()!.querySelector('video')!
    await t.show('syllabus')
    expect(video.hasAttribute('src')).toBe(false)
    await vi.advanceTimersByTimeAsync(5000)
    expect(t.attempts).toHaveLength(0)
    expect((await readPostState(t.repo, post.id)).availableAt).toBeGreaterThan(Date.now())
    await t.show()
    expect(t.card()!.dataset.postId).toBe(post.id)
    expect(text(t.card()!.querySelector('.video-post-notice')!)).toBe('This post will return after its cooldown.')
    // The day's post returns once its cooldown is over.
    await vi.advanceTimersByTimeAsync(60_000)
    await t.show()
    expect(t.card()!.querySelector('.video-watch')).not.toBeNull()
  })

  it('leaves a post being watched alone when Today re-renders', async () => {
    const t = await mount()
    await t.watch()
    const video = t.card()!.querySelector('video')!
    const card = t.card()
    await t.show()
    expect(t.card()).toBe(card)
    expect(video.isConnected).toBe(true)
    expect(t.card()!.querySelectorAll('.video-choices')).toHaveLength(1)
    await t.right()
    expect(text(t.card()!.querySelector('.video-post-notice')!)).toBe('Liked!')
  })

  it('says the learner is all caught up, with the liked count, when no post is left', async () => {
    const storage = memoryRepo()
    for (const p of feed.posts) await likePost(storage.repo, p.id, NOW - DAY)
    const t = await mount(storage)
    expect(t.card()!.querySelector('.video-watch')).toBeNull()
    expect([...t.card()!.querySelectorAll('.today-post-caption p')].map(text)).toEqual(['You’re all caught up', '2 liked videos'])
    expect(t.card()!.querySelector('a[href="#/videos"]')).not.toBeNull()

    const cooling = memoryRepo()
    await likePost(cooling.repo, post.id, NOW - DAY)
    await writePostState(cooling.repo, 'feed-post-02', { availableAt: NOW + 60_000 })
    const c = await mount(cooling)
    expect([...c.card()!.querySelectorAll('.today-post-caption p')].map(text)).toEqual(['You’re all caught up', '1 liked video'])

    const empty = await mount(memoryRepo(), { loadFeed: async (): Promise<VideoFeed> => ({ schemaVersion: 1, posts: [] }) })
    expect([...empty.card()!.querySelectorAll('.today-post-caption p')].map(text)).toEqual(['You’re all caught up', '0 liked videos'])
  })

  it('shows the unavailable state offline when the day’s video isn’t downloaded, with the rest of Today unaffected', async () => {
    vi.stubGlobal('navigator', { ...navigator, onLine: false })
    const resolveUrl = vi.fn(async (_url: string): Promise<string | null> => null)
    const t = await mount(memoryRepo(), { playerOptions: { resolveUrl, cacheVideo: async () => true } })
    t.button('Watch post by @nico')!.click()
    await settle()
    expect(text(t.card()!)).toContain('This video hasn’t been downloaded. Connect to watch it, then it will be available offline.')
    // Not an answered post: it can be retried.
    expect(await readPostState(t.repo, post.id)).toEqual({ availableAt: 0 })
    expect([...t.root.querySelectorAll('h2')].map((h) => h.textContent)).toContain('Speed drill')
    resolveUrl.mockImplementation(async (url) => url)
    t.button('Retry video')!.click()
    await settle()
    expect(t.card()!.querySelector('video[src]')).not.toBeNull()
  })

  it('says so when the videos can’t load, and the rest of Today still shows', async () => {
    const t = await mount(memoryRepo(), { loadFeed: async () => { throw new Error('offline') } })
    expect(text(t.card()!.querySelector('.today-post-caption')!)).toBe('Today’s video is unavailable right now.')
    expect([...t.root.querySelectorAll('h2')].map((h) => h.textContent)).toEqual([
      'Today’s goal', 'Learn', 'Video', 'Reviews', 'Speed drill', '5-day plan',
    ])
  })

  it('doesn’t hold up the rest of Today while the videos are still loading', async () => {
    let arrive: (value: VideoFeed) => void = () => {}
    const t = await mount(memoryRepo(), { loadFeed: () => new Promise<VideoFeed>((resolve) => (arrive = resolve)) })
    expect([...t.root.querySelectorAll('h2')].map((h) => h.textContent)).toEqual([
      'Today’s goal', 'Learn', 'Video', 'Reviews', 'Speed drill', '5-day plan',
    ])
    expect(text(t.card()!.querySelector('.today-post-caption')!)).toBe('Loading today’s video…')
    arrive(feed)
    await settle()
    expect(t.card()!.dataset.postId).toBe(post.id)
    expect(text(t.card()!.querySelector('.today-video-caption')!)).toBe(post.caption)
  })
})
