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
  // While a part's tooltip is open, its name also ends with the English (so screen readers say it).
  const part = (name: string, english?: string) =>
    entry().getByRole('button', { name: `${name}, part of Klavierhauptprobe${english ? `: ${english}` : ''}`, exact: true })
  await expect(entry().locator('.word-part')).toHaveText(['Klavier', 'haupt', 'probe'])
  // Each part has its own 3px underline. Those before the last stop short of the next part, so
  // there's a gap between them; the last one runs the part's full width.
  const underline = (name: string) =>
    part(name).evaluate((el) => {
      // The computed size may be `calc(100% - 3px) 3px`, so resolve the width against the part's box.
      const size = getComputedStyle(el).backgroundSize
      const split = size.lastIndexOf(' ')
      const box = el.clientWidth
      const outer = document.createElement('div')
      outer.style.cssText = `position:absolute;visibility:hidden;width:${box}px`
      const inner = document.createElement('div')
      inner.style.width = size.slice(0, split)
      outer.append(inner)
      document.body.append(outer)
      const width = inner.getBoundingClientRect().width
      outer.remove()
      return { width, height: parseFloat(size.slice(split + 1)), box }
    })
  for (const name of ['Klavier', 'haupt']) {
    const { width, height, box } = await underline(name)
    expect(height).toBe(3)
    expect(width).toBeLessThan(box)
  }
  const last = await underline('probe')
  expect(last.height).toBe(3)
  expect(last.width).toBeCloseTo(last.box, 0)

  const tooltip = entry().getByRole('tooltip')
  await expect(tooltip).toHaveCount(0)
  for (const [name, english] of [['Klavier', 'piano'], ['haupt', 'main'], ['probe', 'rehearsal']]) {
    await part(name).click()
    await expect(tooltip).toHaveCount(1)
    await expect(tooltip).toHaveText(english)
    await expect(tooltip).toBeVisible()
    await expect(part(name, english)).toHaveAttribute('aria-expanded', 'true')
  }
  // Tapping elsewhere hides it.
  await page.getByRole('heading', { level: 1, name: 'Phrasebook' }).click()
  await expect(tooltip).toHaveCount(0)
})
