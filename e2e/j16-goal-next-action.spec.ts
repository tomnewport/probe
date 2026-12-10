import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import type { ContentBundle } from '../src/content/schema'

/**
 * #175: a clear button under the daily goal for what remains. The reported case: the day's
 * lessons are done but reviews are due, so the goal reads "7 of 8 done". The button under the
 * goal names the reviews, shows the count, starts them in one tap, and goes once they're cleared.
 */

const bundle = JSON.parse(readFileSync(new URL('../content/bundle.json', import.meta.url), 'utf8')) as ContentBundle
// A fixed local morning on a lessons day (as in J1), so the goal is "Learn 7 lessons" at 30 minutes a day.
const NOW = new Date(2026, 2, 2, 9, 0, 0).getTime()
const DAY = 24 * 60 * 60 * 1000
const LESSONS = bundle.tracks.flatMap((t) => t.lessonIds).slice(0, 7)
const REVIEWS = bundle.vocab.slice(0, 3).map((v) => `${v.id}:de-en`)

/** Writes progress and review records straight to the learner database. */
async function seed(page: Page, { lessons = [] as string[], reviews = [] as string[], clearReviews = false }) {
  await page.evaluate(
    async ({ lessons, reviews, clearReviews, now, day }) => {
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
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
      db.close()
    },
    { lessons, reviews, clearReviews, now: NOW, day: DAY },
  )
}

test('J16 #175: the lessons are done but reviews are due; the button under the goal starts them', async ({ page }, testInfo) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.clock.setFixedTime(NOW)
  await page.goto('./')
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  await seed(page, { lessons: LESSONS, reviews: REVIEWS })
  await page.reload()

  const goal = page.getByRole('region', { name: 'Today’s goal', exact: true })
  await expect(goal.getByText('7 of 8 done', { exact: true })).toBeVisible()
  await expect(goal.getByText('Reviews are the last step: 3 reviews due.')).toBeVisible()
  const start = goal.getByRole('link', { name: 'Start reviews: 3 reviews due', exact: true })
  await expect(start).toBeVisible()
  await expect(start).toHaveText('Start reviews')
  // Visible with the goal on first view: no scrolling down the feed to find it.
  const box = (await start.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  expect(box.height).toBeGreaterThanOrEqual(44)
  await page.screenshot({ path: testInfo.outputPath('today-reviews-remaining.png') })

  // One step by keyboard: focus the button and press Enter.
  await start.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/reviews$/)
  await expect(page.getByRole('main').getByText('3 cards to review.')).toBeVisible()

  // The reviews cleared (as a finished session would): back on Today the goal is reached, with no button.
  await seed(page, { clearReviews: true })
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Today' }).click()
  await expect(goal.getByText('Goal reached', { exact: true })).toBeVisible()
  await expect(goal.getByRole('link')).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('today-goal-reached.png') })
  expect(errors).toEqual([])
})

test('J16 #175: with lessons left, the button under the goal continues them', async ({ page }, testInfo) => {
  await page.clock.setFixedTime(NOW)
  await page.goto('./')
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  await seed(page, { lessons: LESSONS.slice(0, 2), reviews: REVIEWS })
  await page.reload()
  const goal = page.getByRole('region', { name: 'Today’s goal', exact: true })
  await expect(goal.getByText('5 lessons left, then 3 reviews.')).toBeVisible()
  const next = bundle.lessons.find((l) => l.id === LESSONS[2])!
  const start = goal.getByRole('link', { name: `Start lesson: ${next.title}`, exact: true })
  await expect(start).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('today-lessons-remaining.png') })
  await start.click()
  await expect(page).toHaveURL(new RegExp(`#/syllabus/${LESSONS[2].replace(/\./g, '\\.')}$`))
})
