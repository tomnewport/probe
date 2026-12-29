import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

/**
 * J24: popping the called prop (bonus round). Spec: docs/journeys/j24-requisiten-jagd.md.
 *
 * One test per journey step, run in order on one page. The called prop is read from the call and
 * the content bundle, so the test doesn't depend on which props are called.
 */

test.describe.configure({ mode: 'serial' })

type Bundle = {
  vocab: { id: string; de: string; article?: string }[]
  lines: { id: string; de: string }[]
}
const bundle = JSON.parse(readFileSync(new URL('../content/bundle.json', import.meta.url), 'utf8')) as Bundle
const keyOf = new Map(
  bundle.lines.filter((l) => l.id.startsWith('requisiten-jagd.call.')).map((l) => [l.de, l.id.split('.').pop()!]),
)

let context: BrowserContext
let page: Page
const errors: string[] = []
let popped = ''

const game = () => page.locator('.minigame')
const call = async () => (await game().locator('.jagd-call').textContent())!
const nounOf = (said: string) => said.replace(/^Wo (ist|sind) /, '').replace(/\?$/, '')
const status = () => game().locator('.jagd-status')

/** Taps a bubble where it is now: they never stop drifting, so Playwright can't wait for them to. */
async function pop(selector: string) {
  const box = (await game().locator(selector).first().boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}
const popCalled = async (said: string) => pop(`.jagd-bubble[data-prop="${keyOf.get(said)}"]`)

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

test('1. #54 Speed offers Requisiten-Jagd, with the four packs', async () => {
  await page.goto('./#/speed')
  await page.getByRole('link', { name: 'Play: Requisiten-Jagd', exact: true }).click()
  await expect(page).toHaveURL(/#\/speed\/requisiten-jagd$/)
  const packs = game().getByRole('group', { name: 'Choose a pack' }).getByRole('button')
  await expect(packs).toHaveText([/Requisite/, /Kostüm/, /Maske/, /Ring/])
})

test('2. #54 The called prop pops, with its article, and joins reviews', async () => {
  await game().getByRole('button', { name: /^Requisite/ }).click()
  await expect(game().locator('.jagd-bubble')).toHaveCount(6)
  const said = await call()
  popped = nounOf(said)
  await popCalled(said)
  await expect(status()).toHaveText(new RegExp(`^Richtig: ${popped}\\. \\+\\d+\\. Added to your reviews\\.$`))
})

test('3. #54 Popping another prop misses the call, and names both', async () => {
  await expect(game().locator('.jagd-count')).toHaveText('Call 2 of 8')
  const said = await call()
  await pop(`.jagd-bubble:not([data-prop="${keyOf.get(said)}"])`)
  await expect(status()).toHaveText(new RegExp(`^Not .+\\. Ines called for: ${nounOf(said)}\\. Added to your reviews\\.$`))
  await game().getByRole('button', { name: 'Continue' }).click()
})

test('4. #54 The round ends after eight calls with the score', async () => {
  for (let i = 3; i <= 8; i++) {
    await expect(game().locator('.jagd-count')).toHaveText(`Call ${i} of 8`)
    await popCalled(await call())
    await expect(status()).toHaveText(/^Richtig: /)
  }
  await expect(page.getByText(/^Final score: \d+$/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible()
})

test('5. #54 The popped prop is "In review" in the Phrasebook', async () => {
  await page.getByRole('link', { name: 'Leave session' }).click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Phrasebook' }).click()
  await page.getByLabel('Search German or English').fill(popped.replace(/^\S+ /, ''))
  await expect(page.getByRole('button', { name: `In review: ${popped}`, exact: true })).toBeVisible()
})
