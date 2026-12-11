import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

/**
 * J10: noun genders in the Garderobe (bonus round). Spec: docs/journeys/j10-noun-genders.md.
 *
 * One test per journey step, run in order on one page. Each noun's article is read from the
 * content bundle, so the test doesn't depend on which nouns the round picks.
 */

test.describe.configure({ mode: 'serial' })

type Vocab = { id: string; de: string; partOfSpeech: string; article?: 'der' | 'die' | 'das' }
type Bundle = { tracks: { id: string; lessonIds: string[] }[]; lessons: { id: string; itemIds: string[] }[]; vocab: Vocab[] }
const bundle = JSON.parse(readFileSync(new URL('../content/bundle.json', import.meta.url), 'utf8')) as Bundle
const nouns = bundle.vocab.filter((v) => v.partOfSpeech === 'noun')
const articleOf = new Map(nouns.map((n) => [n.de, n.article!]))
// A new learner's current track is the first one.
const firstTrackItems = new Set(
  bundle.tracks[0].lessonIds.flatMap((id) => bundle.lessons.find((l) => l.id === id)?.itemIds ?? []),
)
const firstTrackNouns = new Set(nouns.filter((n) => firstTrackItems.has(n.id)).map((n) => n.de))

let context: BrowserContext
let page: Page
const errors: string[] = []
let missed = ''

const game = () => page.locator('.minigame')
const room = (article: string) => game().getByRole('group', { name: 'Rooms' }).getByRole('button', { name: article, exact: true })
const word = () => game().locator('.garderobe-word')
const limit = async () => Number(await game().locator('.garderobe-stage').getAttribute('data-limit-ms'))

/** Drags the noun card sideways (der, das) or down (die), the way a learner swipes it. */
async function swipe(cardEl: Locator, article: string) {
  const box = (await cardEl.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const [dx, dy] = { der: [-120, 0], die: [0, 120], das: [120, 0] }[article]!
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx / 2, y + dy / 2)
  await page.mouse.move(x + dx, y + dy)
  await page.mouse.up()
}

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

test('1. #51 Speed offers Der-Die-Das-Garderobe: a noun from the current track and three rooms', async () => {
  await page.goto('./')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Course' }).click()
  await page.getByRole('main').getByRole('link', { name: /^Drills and games/ }).click()
  await page.getByRole('link', { name: 'Play: Der-Die-Das-Garderobe', exact: true }).click()
  await expect(page).toHaveURL(/#\/speed\/der-die-das$/)
  await expect(word()).not.toBeEmpty()
  expect(firstTrackNouns).toContain(await word().textContent())
  for (const article of ['der', 'die', 'das']) await expect(room(article)).toBeVisible()
  await expect(game().getByRole('timer')).toHaveText(/^\d+ s$/)
})

test('2. #51 A wrong room shows the noun with its article and adds it to reviews', async () => {
  missed = (await word().textContent())!
  const article = articleOf.get(missed)!
  const wrong = article === 'der' ? 'das' : 'der'
  await room(wrong).click()
  const status = game().locator('.garderobe-status')
  await expect(status).toHaveText(`Not ${wrong}. It’s ${article} ${missed}. Added to your reviews.`)
  await game().getByRole('button', { name: 'Continue' }).click()
})

test('3. #51 The rest are sorted by swiping and tapping, faster each time, and the round ends', async () => {
  let previous = Infinity
  let i = 0
  const result = page.getByText(/^Final score: \d+$/)
  while (!(await result.isVisible())) {
    const now = (await word().textContent())!
    const ms = await limit()
    expect(ms).toBeLessThanOrEqual(previous)
    previous = ms
    const article = articleOf.get(now)!
    if (i++ % 2 === 0) await swipe(game().locator('.garderobe-card'), article)
    else await room(article).click()
    await expect(game().locator('.garderobe-status')).toHaveText(new RegExp(`^Richtig: ${article} ${now}\\. \\+\\d+$`))
    // The next noun, or the end of the round.
    await expect(word().filter({ hasNotText: new RegExp(`^${now}$`) }).or(result)).toBeVisible()
  }
  expect(previous).toBeLessThan(6000)
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible()
})

test('4. #51 The missed noun is in reviews: Today warms up with it, "In review" in the Phrasebook', async () => {
  const nav = page.getByRole('navigation', { name: 'Main' })
  // The result keeps the session screen: ✕ leaves for Today.
  await page.getByRole('link', { name: 'Leave session' }).click()
  await expect(nav.getByRole('link', { name: 'Today' })).toBeVisible()
  // Today's session warms up with them.
  await expect(page.locator('#today .session-continue')).toHaveAttribute('href', '#/reviews')
  await expect(page.locator('#today .session-step-reviews')).toContainText('Warm-up · 2 cards')
  await nav.getByRole('link', { name: 'Phrasebook' }).click()
  await page.getByLabel('Search German or English').fill(missed)
  const article = articleOf.get(missed)!
  await expect(page.getByRole('button', { name: `In review: ${article} ${missed}`, exact: true })).toBeVisible()
})
