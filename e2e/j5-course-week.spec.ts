import { expect, test, type BrowserContext, type Page } from '@playwright/test'

/**
 * J5: a course week, with days skipped. Spec: docs/journeys/j5-course-week.md.
 *
 * One test per journey step, run in order on one page. The clock is fixed and moved on a day
 * at a time. Lessons themselves are J1's job, so the learner's practice is written straight to
 * their IndexedDB records (a completed lesson and its answers), as the lesson player would.
 */

test.describe.configure({ mode: 'serial' })

const DAY = 24 * 60 * 60 * 1000
// Tuesday 1 Dec 2026, 9am local.
const START = new Date(2026, 11, 1, 9, 0, 0).getTime()

let context: BrowserContext
let page: Page
const errors: string[] = []

// The 5-day plan is on the Course tab, folded under "5-day plan".
const plan = () => page.locator('.course-week')
/** Opens the Course tab (loading the app afresh) and unfolds the plan. */
async function openPlan() {
  // Via Today, so Course is shown afresh even when it was the last screen.
  await page.goto('./#/')
  await page.goto('./#/syllabus')
  const week = page.getByRole('main').locator('.course-week')
  if (!(await week.evaluate((el) => (el as HTMLDetailsElement).open))) await week.locator('summary').click()
}
const rows = () => plan().getByRole('listitem')
const row = (day: string) => rows().filter({ has: page.getByRole('heading', { level: 3, name: day, exact: true }) })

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

/** Writes a completed lesson and some answers to the learner's database, at `at`. */
async function practise(lessonId: string, answers: number, at: number) {
  await page.evaluate(
    async ({ lessonId, answers, at }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('probe-learner')
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      const tx = db.transaction(['progress', 'attempts'], 'readwrite')
      tx.objectStore('progress').put({ id: lessonId, status: 'completed', completedAt: at, updatedAt: at })
      for (let i = 0; i < answers; i++) {
        tx.objectStore('attempts').put({
          id: `j5-${lessonId}-${i}`,
          itemId: lessonId,
          exerciseType: 'flashcard-de-en',
          correct: true,
          responseMs: 2000,
          at: at - i * 1000,
          updatedAt: at,
        })
      }
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve
        tx.onerror = () => reject(tx.error)
      })
      db.close()
    },
    { lessonId, answers, at },
  )
}

test('1. #84 First open: the Course tab shows a plan for today and the next four days, and no further', async () => {
  await page.goto('./')
  // Let the service worker take control, as it would after a first visit, so step 5 can go offline.
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await openPlan()

  await expect(plan()).toBeVisible()
  await expect(rows()).toHaveCount(5)
  await expect(plan().getByRole('heading', { level: 3 })).toHaveText([
    'Today',
    'Tomorrow',
    'Thursday 3 Dec',
    'Friday 4 Dec',
    'Saturday 5 Dec',
  ])
  // Each day is lessons and Speed drills, and the first lessons are the course's first.
  await expect(row('Today')).toContainText(/\d+ lessons and \d+ Speed drills: At the stage door, Signing in/)
  await expect(row('Tomorrow')).toContainText(/\d+ lessons and \d+ Speed drills/)
  await expect(row('Thursday 3 Dec')).toContainText(/lessons/)
})

test('2. #84 After a lesson, today shows what was done and what is left', async () => {
  await practise('ankommen.pfoertner.vocab', 12, START + 30 * 60 * 1000)
  await page.clock.setFixedTime(START + 60 * 60 * 1000)
  await openPlan()
  const today = row('Today')
  await expect(today).toContainText('So far: Completed At the stage door · 12 answers')
  await expect(today).toContainText(/\d+ more lessons and \d+ Speed drills: Signing in/)
})

test('3. #84 Next day: yesterday is a retro, and the plan still looks five days ahead', async () => {
  await page.clock.setFixedTime(START + DAY)
  await openPlan()
  await expect(rows()).toHaveCount(6)
  await expect(row('Yesterday')).toContainText('Completed At the stage door · 12 answers')
  await expect(plan().getByRole('heading', { level: 3 }).last()).toHaveText('Sunday 6 Dec')
})

test('4. #84 Skips three days: the plan picks up where they are, with no penalty', async () => {
  // Saturday 5 Dec; nothing was done on Wednesday, Thursday or Friday.
  await page.clock.setFixedTime(START + 4 * DAY)
  await openPlan()
  await expect(plan().getByRole('heading', { level: 3 })).toHaveText([
    'Tuesday 1 Dec',
    'Today',
    'Tomorrow',
    'Monday 7 Dec',
    'Tuesday 8 Dec',
    'Wednesday 9 Dec',
  ])
  // Only the day practised has a retro; the skipped days aren't shown or counted against them.
  await expect(row('Tuesday 1 Dec')).toContainText('Completed At the stage door')
  await expect(row('Today')).toContainText(/Signing in/)
  await expect(plan()).not.toContainText(/missed|behind|overdue|late/i)
})

test('5. #84 Offline: the plan still loads from the cache', async () => {
  await context.setOffline(true)
  try {
    await openPlan()
    await expect(page.locator('#status')).toHaveText('Offline')
    await expect(rows()).toHaveCount(6)
    await expect(row('Today')).toContainText(/Signing in/)
  } finally {
    await context.setOffline(false)
  }
})
