import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

/**
 * J17: a character video in a lesson. Spec: docs/journeys/j17-lesson-video.md.
 *
 * One test per journey step, run in order on one page, at phone and desktop sizes. The post and
 * its answers come from the authored definitions, so the test follows the published content.
 */

test.describe.configure({ mode: 'serial' })

type Question = { prompt: string; choices: string[]; answerIndex: number }
const authored = JSON.parse(readFileSync(new URL('../docs/feed/posts-001-020.json', import.meta.url), 'utf8')) as {
  posts: { id: string; username: string; questions: Question[] }[]
}
const bundle = JSON.parse(readFileSync(new URL('../content/bundle.json', import.meta.url), 'utf8')) as {
  lessons: { id: string; title: string; videos?: { postId: string; placement: string }[] }[]
}
const LESSON = bundle.lessons.find((l) => l.id === 'probe.regie.vocab')!
const POST = authored.posts.find((p) => p.id === LESSON.videos![0].postId)!

let context: BrowserContext
let page: Page
const errors: string[] = []

const main = () => page.getByRole('main')
const step = () => main().getByRole('region', { name: 'Character video' })
const lessonUrl = `./#/syllabus/${LESSON.id}`

test.beforeAll(async ({ browser }, testInfo) => {
  context = await browser.newContext(testInfo.project.use)
  page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    // Character media (#116) is prefetched by each lesson and fetched on demand, so a fetch cut
    // off by going offline is expected and outside this journey. Everything else counts.
    if (new URL(m.location().url || 'about:blank').pathname.includes('/media/')) return
    errors.push(m.text())
  })
  await page.clock.setFixedTime(new Date(2026, 2, 2, 9, 0, 0).getTime())
})

test.afterAll(async () => {
  await context.close()
})

test.afterEach(() => {
  expect(errors, 'console errors').toEqual([])
})

test('1. #136 Starting "The director\'s words" opens with a square character video before the exercises', async () => {
  expect(LESSON.videos![0].placement).toBe('before')
  await page.goto('./')
  // Let the service worker take control, as after a first visit, so step 4 can go offline.
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)

  await page.goto(lessonUrl)
  await expect(main().getByRole('heading', { level: 2, name: LESSON.title })).toBeVisible()
  await expect(step()).toBeVisible()
  await expect(step().getByRole('article', { name: `Post by @${POST.username}` })).toBeVisible()
  await expect(step().locator('[lang="de"]')).toBeVisible()
  // The exercises wait until the video step is done.
  await expect(main().locator('.flashcards-prompt')).toHaveCount(0)
  const video = step().locator('video')
  await expect(video).toHaveAttribute('src', new RegExp(`feed-videos/${POST.id}-[a-f0-9]+\\.mp4$`))
  const size = (await video.boundingBox())!
  expect(Math.abs(size.width - size.height)).toBeLessThan(2)
})

test('2. #136 Watches it and answers its two questions, untimed, one at a time', async () => {
  const video = step().locator('video')
  // Play the shipped MP4 with its assigned voices.
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await expect(step().getByRole('group', { name: POST.questions[0].prompt })).toBeVisible({ timeout: 30_000 })
  await expect(step().getByRole('group', { name: POST.questions[1].prompt })).toHaveCount(0)
  // Lesson pacing: no countdown, and the video can be replayed while answering.
  await expect(step().getByText('Take your time. You can replay the video.')).toBeVisible()
  await expect(step().getByRole('timer')).not.toHaveText(/s left/)
  await expect(video).toHaveJSProperty('controls', true)
  const [first, second] = POST.questions
  const pick = (q: Question, choice: string) => step().getByRole('group', { name: q.prompt }).getByRole('button', { name: choice, exact: true })
  await expect(pick(first, first.choices[first.answerIndex])).toBeEnabled()
  await pick(first, first.choices[first.answerIndex]).click()
  const wrong = second.choices.find((_, i) => i !== second.answerIndex)!
  await expect(pick(second, wrong)).toBeEnabled()
  await pick(second, wrong).click()
})

test('3. #136 Sees feedback with the right answer, continues to the lesson\'s flashcards', async () => {
  await expect(step().getByText('1 of 2 right.')).toBeVisible()
  await expect(step().getByText(`Answer: ${POST.questions[1].choices[POST.questions[1].answerIndex]}`)).toBeVisible()
  await expect(step().getByText('Available offline')).toBeVisible()
  await step().getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(step()).toHaveCount(0)
  await expect(main().locator('.flashcards-prompt')).toBeVisible()
})

test('4. #136 Leaves mid-lesson; offline, back in the unfinished lesson, the saved video replays without asking again', async () => {
  // Leave the lesson for its track (the video step is done, the flashcards are under way).
  await main().getByRole('link', { name: 'Probe', exact: true }).click()
  await expect(main().getByRole('heading', { level: 2, name: 'Probe' })).toBeVisible()
  await context.setOffline(true)
  try {
    await main().getByRole('link', { name: new RegExp(`^Continue\\s*: ${LESSON.title}$`) }).click()
    await expect(step().getByText('You’ve answered this video’s questions. Watch it again, or continue.')).toBeVisible()
    const video = step().locator('video')
    await expect(video).toHaveAttribute('src', new RegExp(`feed-videos/${POST.id}-[a-f0-9]+\\.mp4$`))
    await video.evaluate((v: HTMLVideoElement) => v.play())
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0)
    await expect(step().locator('.video-choices')).toHaveCount(0)
    await step().getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(main().locator('.flashcards-prompt')).toBeVisible()
    await expect(page.locator('video[src]')).toHaveCount(0)
  } finally {
    await context.setOffline(false)
  }
})
