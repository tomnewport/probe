import { expect, test, type BrowserContext, type Page } from '@playwright/test'

/**
 * J9: reading the markings in a score. Spec: docs/journeys/j9-score-markings.md.
 *
 * One test per journey step, run in order on one page, at phone and desktop sizes.
 */

test.describe.configure({ mode: 'serial' })

let context: BrowserContext
let page: Page
const errors: string[] = []

const main = () => page.getByRole('main')
const nav = (name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name })

test.beforeAll(async ({ browser }, testInfo) => {
  context = await browser.newContext(testInfo.project.use)
  page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.clock.setFixedTime(new Date(2026, 2, 2, 9, 0, 0).getTime())
})

test.afterAll(async () => {
  await context.close()
})

test.afterEach(() => {
  expect(errors, 'console errors').toEqual([])
})

test('1. #44 #158 The score lesson in the Probe track can be started and shows the excerpt with its markings to tap', async () => {
  await page.goto('./')
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  await nav('Course').click()
  await main().getByRole('link', { name: /Probe/ }).first().click()
  // A playable lesson (#158): offered to start, not "Coming soon".
  await expect(main().getByRole('heading', { level: 2, name: 'Probe' })).toBeVisible()
  await expect(main().getByText(/coming soon/i)).toHaveCount(0)
  await main().getByRole('link', { name: /^Start\s*: Markings in the score$/ }).click()
  await expect(page).toHaveURL(/#\/syllabus\/probe\.partitur\.zeichen$/)
  await expect(main().getByRole('img', { name: /^Score: Abendlied/ })).toBeVisible()
  await expect(main().getByRole('button', { name: 'Marking: zurückhaltend' })).toBeVisible()
  await expect(main().getByRole('button', { name: /^Marking: / })).toHaveCount(3)
  // No empty marking card shows before a marking is tapped.
  await expect(main().locator('.score-marking-card')).toBeHidden()
  // Done is held back until every marking has been opened.
  await expect(main().getByRole('button', { name: 'Done' })).toBeHidden()
})

test('2. #44 Tapping a marking shows what it means, how a conductor says it, and audio', async () => {
  await main().getByRole('button', { name: 'Marking: zurückhaltend' }).click()
  const card = main().getByRole('region', { name: 'zurückhaltend' })
  await expect(card).toBeVisible()
  await expect(card.getByText('holding back; slowing down')).toBeVisible()
  await expect(card.getByRole('heading', { name: 'In rehearsal' })).toBeVisible()
  await expect(card.getByText('Hier bitte etwas zurückhalten')).toBeVisible()
  await expect(card.getByRole('button', { name: 'Play word: zurückhaltend' })).toBeVisible()
  await expect(card.getByRole('button', { name: 'Play phrase: Hier bitte etwas zurückhalten' })).toBeVisible()
  // The card sits against the score, beside its marking, not down the page.
  const score = await main().locator('.score-markings-score').boundingBox()
  const box = await card.boundingBox()
  expect(box!.y).toBeGreaterThanOrEqual(score!.y)
  expect(box!.y).toBeLessThan(score!.y + score!.height + 40)
})

test('3. #44 Add to review puts it in the review deck, so Today warms up with the reviews due', async () => {
  await main().getByRole('button', { name: 'Add to review: zurückhaltend' }).click()
  await expect(main().getByRole('button', { name: 'In review: zurückhaltend' })).toBeVisible()
  await expect(main().getByRole('button', { name: 'Done' })).toBeHidden()
  await main().getByRole('button', { name: 'Marking: Ruhig' }).click()
  await expect(main().getByRole('button', { name: 'Done' })).toBeHidden()
  await main().getByRole('button', { name: 'Marking: die Fermate' }).click()
  await main().getByRole('button', { name: 'Done' }).click()
  await expect(main().getByRole('heading', { name: 'Lesson complete' })).toBeVisible()

  // The checkpoint keeps the session screen: ✕ leaves for Today.
  await page.getByRole('link', { name: 'Leave session' }).click()
  await expect(nav('Today')).toBeVisible()
  await expect(page.locator('#today .session-continue')).toHaveAttribute('href', '#/reviews')
  await expect(page.locator('#today .session-step-reviews')).toContainText('Warm-up · 2 cards')
})
