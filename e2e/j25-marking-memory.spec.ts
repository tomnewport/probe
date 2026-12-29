import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

/**
 * J25: Markierungs-Memory (bonus round). Spec: docs/journeys/j25-marking-memory.md.
 *
 * One test per journey step, run in order on one page. Clips are blocked and speech synthesis is
 * stubbed to record what is said, so the test knows each instruction card's phrase; the pairs come
 * from the content bundle's score markings.
 */

test.describe.configure({ mode: 'serial' })

type Win = { __said: string[] }
type Bundle = {
  scores: { map: string; markings?: { markingId: string; usageId: string }[] }[]
  vocab: { id: string; de: string }[]
}
const read = (path: string) => JSON.parse(readFileSync(new URL(`../content/${path}`, import.meta.url), 'utf8'))
const bundle = read('bundle.json') as Bundle
/** Each phrase's marking as its card is named: the printed text, or the kind of sign. */
const markingFor = new Map(
  bundle.scores.flatMap((s) => {
    const marks = (read(s.map) as { markings: { id: string; type: string; text?: string }[] }).markings
    return (s.markings ?? []).map((m): [string, string] => {
      const mark = marks.find((x) => x.id === m.markingId)!
      return [bundle.vocab.find((v) => v.id === m.usageId)!.de, mark.text ?? mark.type]
    })
  }),
)
const PAIRS = Math.min(6, markingFor.size)

let context: BrowserContext
let page: Page
const errors: string[] = []
/** Card numbers by the marking they show and by the phrase they say. */
const marks = new Map<string, number>()
const phrases = new Map<string, number>()

const game = () => page.locator('.minigame')
const cards = (kind: 'marking' | 'phrase') => game().locator(`.memory-card[data-kind="${kind}"]`)
const card = (n: number) => game().getByRole('button', { name: new RegExp(`^Card ${n},`) })
const lastSaid = () => page.evaluate(() => (window as unknown as Win).__said.at(-1))
const numberOf = (name: string) => Number(name.match(/^Card (\d+)/)![1])

test.beforeAll(async ({ browser }, testInfo) => {
  context = await browser.newContext({ ...testInfo.project.use, serviceWorkers: 'block' })
  await context.route('**/*.mp3', (route) => route.fulfill({ status: 200, contentType: 'audio/mpeg', body: '' }))
  await context.addInitScript(() => {
    const w = window as unknown as Win
    w.__said = []
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        speak(u: SpeechSynthesisUtterance) {
          w.__said.push(u.text)
          setTimeout(() => u.onend?.(new Event('end') as SpeechSynthesisEvent), 100)
        },
        cancel() {},
        getVoices: () => [],
      },
    })
  })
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

test('1. #55 Speed offers the game, with and without a time limit', async () => {
  await page.goto('./#/speed')
  await page.getByRole('link', { name: 'Play: Markierungs-Memory', exact: true }).click()
  await expect(page).toHaveURL(/#\/speed\/markierungs-memory$/)
  await expect(game().getByRole('button', { name: 'Against the clock (90 s)' })).toBeVisible()
  await game().getByRole('button', { name: 'No time limit' }).click()
  await expect(cards('marking')).toHaveCount(PAIRS)
  await expect(cards('phrase')).toHaveCount(PAIRS)
  await expect(game().getByRole('timer')).toBeHidden()
  // Every card fits on the screen at once.
  await expect(cards('marking').or(cards('phrase')).last()).toBeInViewport({ ratio: 1 })
})

test('2. #55 Turning cards shows the engraved marking and speaks the instruction', async () => {
  for (let i = 0; i < PAIRS; i++) {
    const mark = cards('marking').nth(i)
    const phrase = cards('phrase').nth(i)
    if ((await mark.getAttribute('data-state')) !== 'paired') {
      await mark.click()
      // The marking itself is drawn, inside its card.
      const sign = mark.locator('.tempo, .dir, .dynam, .fermata, .hairpin, .breath')
      await expect(sign).toBeVisible()
      await expect.poll(async () => {
        const [inner, outer] = [(await sign.boundingBox())!, (await mark.boundingBox())!]
        return inner.width > 8 && inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height
      }).toBe(true)
    }
    const name = (await mark.getAttribute('aria-label'))!
    marks.set(name.match(/^Card \d+, marking: (.+?)(, paired)?$/)![1], numberOf(name))
    if ((await phrase.getAttribute('data-state')) === 'paired') continue
    const before = await page.evaluate(() => (window as unknown as Win).__said.length)
    await phrase.click()
    await expect.poll(() => page.evaluate(() => (window as unknown as Win).__said.length)).toBeGreaterThan(before)
    phrases.set((await lastSaid())!, numberOf((await phrase.getAttribute('aria-label'))!))
    // A miss turns back over on its own.
    await expect(game().locator('.memory-card[data-state="up"]')).toHaveCount(0)
  }
  expect(marks.size).toBe(PAIRS)
  for (const de of phrases.keys()) expect(markingFor.has(de), de).toBe(true)
})

test('3. #55 Each pair stays up with its words, and the round ends on the list of pairs', async () => {
  for (const [de, n] of phrases) {
    if ((await card(n).getAttribute('data-state')) === 'paired') continue
    await card(marks.get(markingFor.get(de)!)!).click()
    await card(n).click()
    await expect(card(n)).toHaveAttribute('data-state', 'paired')
    await expect(card(n)).toHaveText(de)
  }
  await expect(game().getByText(`You found all ${PAIRS} pairs.`)).toBeVisible()
  await expect(game().getByRole('list', { name: 'The pairs' }).getByRole('listitem')).toHaveCount(PAIRS)
  await game().getByRole('button', { name: 'Continue' }).click()
  const result = page.getByText(/^Final score: \d+$/)
  await expect(result).toBeVisible()
  expect(Number((await result.textContent())!.match(/\d+/)![0])).toBeGreaterThanOrEqual(PAIRS * 5)
})

test('4. #55 Against the clock: a countdown runs, and the round ends when it does', async () => {
  await page.clock.install()
  await page.getByRole('button', { name: 'Play again' }).click()
  await game().getByRole('button', { name: 'Against the clock (90 s)' }).click()
  await expect(game().getByRole('timer')).toHaveText(/^\d+ s$/)
  await page.clock.runFor(91_000)
  await expect(game().getByText(`Time’s up. You found 0 of ${PAIRS} pairs.`)).toBeVisible()
  await expect(game().getByRole('list', { name: 'The pairs' }).getByRole('listitem')).toHaveCount(PAIRS)
})
