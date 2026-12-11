import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import type { ContentBundle } from '../src/content/schema'
import { dayNumber } from '../src/today/goals'

/**
 * #175, now through the one-button session (proposal A): Today shows a single Continue button that
 * plays the next step of a ready-made session. With reviews due, the session opens with a warm-up of
 * reviews; once they are cleared, Continue moves on to the next step. With lessons left and nothing
 * due, Continue names the next lesson and opens it.
 */

const bundle = JSON.parse(readFileSync(new URL('../content/bundle.json', import.meta.url), 'utf8')) as ContentBundle
// A fixed local morning (as in J1).
const NOW = new Date(2026, 2, 2, 9, 0, 0).getTime()
const DAY = 24 * 60 * 60 * 1000
const LESSONS = bundle.tracks.flatMap((t) => t.lessonIds).slice(0, 7)
const REVIEWS = bundle.vocab.slice(0, 3).map((v) => `${v.id}:de-en`)

type Log = Partial<Record<'speed' | 'reviews' | 'bonus' | 'video', number>>

/** Writes progress, review and session-log records straight to the learner database. */
async function seed(page: Page, { lessons = [] as string[], reviews = [] as string[], clearReviews = false, log = undefined as Log | undefined }) {
  await page.evaluate(
    async ({ lessons, reviews, clearReviews, log, today, now, day }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('probe-learner')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const tx = db.transaction(['progress', 'reviews', 'settings'], 'readwrite')
      for (const id of lessons) tx.objectStore('progress').put({ id, status: 'completed', completedAt: now - 1000, updatedAt: now })
      if (clearReviews) tx.objectStore('reviews').clear()
      for (const id of reviews) {
        tx.objectStore('reviews').put({ id, due: now - day, lastReviewedAt: now - 2 * day, reps: 1, lapses: 0, params: { ease: 2.5, intervalDays: 1 }, updatedAt: now })
      }
      tx.objectStore('settings').put({ id: 'sound', value: false, updatedAt: now })
      if (log) {
        const value = JSON.stringify({ day: today, speed: 0, reviews: 0, bonus: 0, video: 0, ...log })
        tx.objectStore('settings').put({ id: 'sessionLog', value, updatedAt: now })
      }
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
      db.close()
    },
    { lessons, reviews, clearReviews, log, today: dayNumber(NOW), now: NOW, day: DAY },
  )
}

const session = (page: Page) => page.locator('#today').getByRole('region', { name: 'Today’s practice', exact: true })

test('J16 #175: reviews are due; the session warms up with them, then moves on', async ({ page }, testInfo) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.clock.setFixedTime(NOW)
  await page.goto('./')
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  await seed(page, { lessons: LESSONS, reviews: REVIEWS })
  await page.reload()

  const go = session(page).getByRole('link', { name: 'Continue: Reviews, warm-up · 3 cards', exact: true })
  await expect(go).toBeVisible()
  await expect(go).toHaveText('Continue')
  await expect(go).toHaveAttribute('href', '#/reviews')
  // Visible on first view, and a comfortable tap target.
  const box = (await go.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  expect(box.height).toBeGreaterThanOrEqual(44)
  await page.screenshot({ path: testInfo.outputPath('today-reviews-warm-up.png') })

  // One step by keyboard: focus the button and press Enter.
  await go.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/reviews$/)
  // One title and one count: the header's "1 of 3" stands in for the screen's own count.
  await expect(page.getByRole('banner').getByRole('progressbar', { name: 'Progress' })).toHaveAttribute('aria-valuetext', '1 of 3')
  await expect(page.getByRole('main').getByText('3 cards to review.')).toBeHidden()

  // The reviews cleared (as a finished warm-up would): back on Today, Continue moves on to a drill.
  await seed(page, { clearReviews: true, log: { reviews: 1 } })
  await page.getByRole('link', { name: 'Leave session' }).click()
  const next = session(page).locator('.session-continue')
  await expect(next).toHaveAttribute('href', /^#\/speed\//)
  await expect(session(page).locator('.session-step-reviews')).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('today-after-reviews.png') })
  expect(errors).toEqual([])
})

test('J16 #175: with lessons left and nothing due, Continue names the next lesson and opens it', async ({ page }, testInfo) => {
  await page.clock.setFixedTime(NOW)
  await page.goto('./')
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  await seed(page, { lessons: LESSONS.slice(0, 2), log: { speed: 2 } })
  await page.reload()
  const next = bundle.lessons.find((l) => l.id === LESSONS[2])!
  const go = session(page).getByRole('link', { name: `Continue: ${next.title}, lesson`, exact: false })
  await expect(go).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('today-lesson-next.png') })
  await go.click()
  await expect(page).toHaveURL(new RegExp(`#/syllabus/${LESSONS[2].replace(/\./g, '\\.')}$`))
})
