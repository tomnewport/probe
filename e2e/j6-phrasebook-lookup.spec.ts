import { expect, test, type BrowserContext, type Page } from '@playwright/test'

/**
 * J6: looking a word up mid-rehearsal. Spec: docs/journeys/j6-phrasebook-lookup.md.
 *
 * One test per journey step, run in order on one page, at phone and desktop sizes.
 */

test.describe.configure({ mode: 'serial' })

let context: BrowserContext
let page: Page
const errors: string[] = []

const main = () => page.getByRole('main')
// Found by its meaning: an open tooltip sits inside the word's text.
const entry = () => main().getByRole('listitem').filter({ hasText: 'piano dress rehearsal' })

test.beforeAll(async ({ browser }, testInfo) => {
  context = await browser.newContext(testInfo.project.use)
  page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
})

test.afterAll(async () => {
  await context.close()
})

test.afterEach(() => {
  expect(errors, 'console errors').toEqual([])
})

test('1. #27 Searching the Phrasebook finds the word, with its article and meaning', async () => {
  await page.goto('./')
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Phrasebook' }).click()
  await page.getByLabel('Search German or English').fill('Klavierhauptprobe')
  await expect(entry()).toHaveCount(1)
  await expect(entry().locator('.phrasebook-de')).toHaveText('die Klavierhauptprobe')
})

test('2. #138 Each part of the compound is underlined and shows its English when tapped', async () => {
  const part = (name: string) => entry().getByRole('button', { name: `${name}, part of Klavierhauptprobe`, exact: true })
  await expect(entry().locator('.word-part')).toHaveText(['Klavier', 'haupt', 'probe'])
  // Each part has its own underline.
  const underline = await part('haupt').evaluate((el) => getComputedStyle(el).backgroundSize)
  expect(underline).toMatch(/3px$/)

  const tooltip = entry().getByRole('tooltip')
  await expect(tooltip).toHaveCount(0)
  for (const [name, english] of [['Klavier', 'piano'], ['haupt', 'main'], ['probe', 'rehearsal']]) {
    await part(name).click()
    await expect(tooltip).toHaveCount(1)
    await expect(tooltip).toHaveText(english)
    await expect(tooltip).toBeVisible()
    await expect(part(name)).toHaveAttribute('aria-expanded', 'true')
  }
  // Tapping elsewhere hides it.
  await page.getByRole('heading', { level: 1, name: 'Phrasebook' }).click()
  await expect(tooltip).toHaveCount(0)
})
