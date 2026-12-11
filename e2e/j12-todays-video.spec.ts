import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { dailyRandom, pickDailyPost } from '../src/video-feed/daily'

/**
 * J12: Today's video. Spec: docs/journeys/j12-todays-video.md.
 *
 * One test per journey step, run in order on one page. The clock is fixed on a day whose pick,
 * for a fresh profile, is the pilot post by @nico (worked out with the app's own date-seeded pick,
 * so the test follows the published posts), and the answers come from the authored key.
 */

test.describe.configure({ mode: 'serial' })

type Question = { prompt: string; choices: string[]; answerIndex: number }
const authored = JSON.parse(readFileSync(new URL('../docs/feed/posts-001-020.json', import.meta.url), 'utf8')) as {
  posts: { id: string; questions: Question[] }[]
}
const published = JSON.parse(readFileSync(new URL('../docs/feed/media-manifest.json', import.meta.url), 'utf8')) as {
  posts: { id: string }[]
}
const PILOT = 'feed-pilot-01'
const pilot = authored.posts.find((p) => p.id === PILOT)!

const DAY = 24 * 60 * 60 * 1000
// The first local morning from 2 March 2026 whose video, with nothing liked yet, is the pilot.
const START = (() => {
  const from = new Date(2026, 2, 2, 9, 0, 0).getTime()
  for (let i = 0; i < 365; i++) {
    const at = from + i * DAY
    if (pickDailyPost(published.posts, new Map(), at, dailyRandom(at))?.id === PILOT) return at
  }
  throw new Error('No day in a year picks the pilot')
})()

let context: BrowserContext
let page: Page
const errors: string[] = []

const card = () => page.getByRole('region', { name: 'Video', exact: true })
const videoPost = () => page.locator('article.today-post-video')
const tabBar = () => page.getByRole('navigation', { name: 'Main' })
/** Opens Videos from the header's menu. */
async function openVideos() {
  await page.getByRole('banner').getByLabel('More').click()
  await page.getByRole('banner').getByRole('link', { name: 'Videos', exact: true }).click()
}

test.beforeAll(async ({ browser }, testInfo) => {
  context = await browser.newContext(testInfo.project.use)
  page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.clock.setFixedTime(START)
})

test.afterAll(async () => {
  await context.close()
})

test.afterEach(() => {
  expect(errors, 'console errors').toEqual([])
})

test('1. #161 Videos, from the header’s menu, opens with today’s video card for @nico', async () => {
  await page.goto('./')
  // Let the service worker take control now, as it would after a first visit, so step 4 can go offline.
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)

  await openVideos()
  await expect(page).toHaveURL(/#\/videos$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Videos' })).toBeVisible()
  await expect(page.locator('#videos > article').first()).toHaveAccessibleName('Video')
  await expect(videoPost()).toHaveAttribute('data-post-id', PILOT)
  await expect(card().locator('.today-post-handle')).toHaveText('@nico')
  await expect(card().locator('[lang="de"]')).toBeVisible()
  const watch = card().getByRole('button', { name: 'Watch post by @nico', exact: true })
  await expect(watch).toBeVisible()
  const size = (await watch.boundingBox())!
  expect(Math.abs(size.width - size.height)).toBeLessThan(2)
})

test('2. #161 Watches it and answers both questions right, one at a time', async () => {
  await card().getByRole('button', { name: 'Watch post by @nico', exact: true }).click()
  const video = card().locator('video')
  await expect(video).toHaveAttribute('src', /feed-videos\/feed-pilot-01-[a-f0-9]+\.mp4$/)
  const size = (await video.boundingBox())!
  expect(Math.abs(size.width - size.height)).toBeLessThan(2)
  // Play the actual shipped MP4 to exercise media events and the assigned-voice asset.
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await expect(card().getByRole('group', { name: pilot.questions[0].prompt })).toBeVisible({ timeout: 20_000 })
  await expect(card().getByRole('group', { name: pilot.questions[1].prompt })).toHaveCount(0)
  await expect(card().getByRole('timer')).toHaveText(/^\d+ s left$/)
  for (const question of pilot.questions) {
    const answer = card().getByRole('group', { name: question.prompt }).getByRole('button', { name: question.choices[question.answerIndex], exact: true })
    // Choices take answers once the answer window opens, on the frame after they are shown.
    await expect(answer).toBeEnabled()
    await answer.focus()
    await answer.press('Enter')
  }
})

test('3. #161 Sees "Liked!", and the post joins the liked videos below, where it replays', async () => {
  await expect(card().getByText('Liked!', { exact: true })).toBeVisible()
  await expect(card().locator('video')).toHaveCount(0)
  // The liked list loads when the screen is shown.
  await page.reload()
  await expect(page.getByRole('heading', { level: 2, name: 'Liked videos' })).toBeVisible()
  await expect(page.locator('article.video-post')).toHaveCount(1)
  await page.getByRole('button', { name: 'Watch post by @nico', exact: true }).click()
  // The player saves the video before giving the element its source; play once it has one.
  const video = page.locator('.video-post-video')
  await expect(video).toHaveAttribute('src', /feed-videos\/feed-pilot-01-[a-f0-9]+\.mp4$/)
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await expect(page.getByText('Available offline', { exact: true })).toBeVisible()
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0)
  // Collection mode: a replay, no questions, no score.
  await expect(page.locator('.video-choices')).toHaveCount(0)
  await expect(page.getByText(/Score|Finish round/)).toHaveCount(0)
})

test('4. #161 Offline, after a reload, the liked post still replays; leaving stops it', async () => {
  await context.setOffline(true)
  try {
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'Videos' })).toBeVisible()
    await page.getByRole('button', { name: 'Watch post by @nico', exact: true }).click()
    const saved = page.locator('.video-post-video')
    await expect(saved).toHaveAttribute('src', /feed-videos\/feed-pilot-01-[a-f0-9]+\.mp4$/)
    await saved.evaluate((v: HTMLVideoElement) => v.play())
    await expect.poll(() => saved.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0)
    await expect(page.locator('.video-choices')).toHaveCount(0)
    // Leaving mid-video stops playback.
    await tabBar().getByRole('link', { name: 'Today' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
    await expect(page.locator('video[src]')).toHaveCount(0)
    await openVideos()
    await expect(card().getByText('Liked!', { exact: true })).toBeVisible()
  } finally {
    await context.setOffline(false)
  }
})

test('5. #161 The next day, Videos offers a different post', async () => {
  await page.clock.setFixedTime(START + DAY)
  // Reopening the app on Videos the next day.
  await page.goto('./#/videos')
  await page.reload()
  await expect(card().getByRole('button', { name: /^Watch post by @/ })).toBeVisible()
  await expect(videoPost()).toHaveAttribute('data-post-id', /./)
  expect(await videoPost().getAttribute('data-post-id')).not.toBe(PILOT)
  await expect(card().getByText('Liked!', { exact: true })).toHaveCount(0)
})
