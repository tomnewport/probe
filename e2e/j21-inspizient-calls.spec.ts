import { expect, test, type BrowserContext, type Page } from '@playwright/test'

/**
 * J21: catching my call on the tannoy (Speed drill). Spec: docs/journeys/j21-inspizient-calls.md.
 *
 * One test per journey step, run in order on one page. Speech synthesis is stubbed to record
 * each call and end it after half a second, so the test knows which call is playing; whether
 * it is the learner's is read from the "Listen for" list the drill shows.
 */

test.describe.configure({ mode: 'serial' })

type Win = { __said: string[]; __noiseStarts: number }

let context: BrowserContext
let page: Page
const errors: string[] = []
let listenFor: string[] = []

const drill = () => page.locator('.inspizient-drill')
const me = () => drill().getByRole('button', { name: 'That’s me!' })
const said = () => page.evaluate(() => (window as unknown as Win).__said)
const isMine = (call: string) => listenFor.some((words) => call.toLowerCase().includes(words.toLowerCase()))

/** Waits for call `n` (1-based) to be spoken and returns it. */
async function call(n: number): Promise<string> {
  await expect(drill().locator('.inspizient-progress')).toHaveText(`Call ${n} of 12`)
  await expect.poll(async () => (await said()).length).toBeGreaterThanOrEqual(n)
  return (await said())[n - 1]
}

test.beforeAll(async ({ browser }, testInfo) => {
  context = await browser.newContext(testInfo.project.use)
  await context.addInitScript(() => {
    const w = window as unknown as Win
    w.__said = []
    w.__noiseStarts = 0
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        speak(u: SpeechSynthesisUtterance) {
          w.__said.push(u.text)
          setTimeout(() => u.onend?.(new Event('end') as SpeechSynthesisEvent), 500)
        },
        cancel() {},
      },
    })
    const Real = window.AudioContext
    window.AudioContext = class extends Real {
      resume() {
        w.__noiseStarts++
        return super.resume()
      }
    }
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

test('1. #37 Inspizient calls says who I am, what to listen for, and offers noise levels', async () => {
  await page.goto('./#/speed')
  await page.getByRole('link', { name: 'Play: Inspizient calls', exact: true }).click()
  await expect(page).toHaveURL(/#\/speed\/inspizient$/)
  await expect(drill().locator('.inspizient-you')).toHaveText(/^You (are Frau Neumann, a soloist|sing in the (ladies’|men’s) chorus)\.$/)
  const items = drill().getByRole('list', { name: 'Listen for' }).getByRole('listitem')
  await expect(items).toHaveCount(3)
  listenFor = await items.allTextContents()
  const noise = drill().getByRole('group', { name: 'Backstage noise' })
  await expect(noise.getByRole('radio')).toHaveCount(4)
  await expect(noise.getByRole('radio', { name: 'Busy' })).toBeChecked()
  await expect(drill().getByRole('button', { name: 'Start' })).toBeVisible()
  await expect(me()).toBeHidden()
})

test('2. #37 Loud and Start: the first call plays over the backstage noise', async () => {
  await drill().getByRole('group', { name: 'Backstage noise' }).getByRole('radio', { name: 'Loud' }).check()
  await drill().getByRole('button', { name: 'Start' }).click()
  await expect(me()).toBeVisible()
  await expect(me()).toBeFocused()
  expect(await call(1)).toMatch(/bitte/)
  expect(await page.evaluate(() => (window as unknown as Win).__noiseStarts)).toBeGreaterThan(0)
})

let n = 1

test('3. #37 Tapping for someone else’s call shows what Ines called and what it meant', async () => {
  for (; n <= 12; n++) {
    const text = await call(n)
    await me().click()
    if (!isMine(text)) {
      await expect(drill().locator('.inspizient-verdict')).toHaveText('Not your call. Ines called:')
      await expect(drill().locator('.inspizient-said')).toHaveText(`„${text}“`)
      await expect(drill().locator('.inspizient-meaning')).not.toBeEmpty()
      await expect(drill().getByRole('button', { name: 'Continue' })).toBeFocused()
      return
    }
    await expect(drill().getByRole('status')).toHaveText(/^Yes, that was your call\. \d+\.\d s$/)
  }
  throw new Error('No call for someone else in the round')
})

test('4. #37 Tapping only for my own calls, the round ends with the result and every call', async () => {
  test.setTimeout(90_000)
  await drill().getByRole('button', { name: 'Continue' }).click()
  for (n++; n <= 12; n++) {
    const text = await call(n)
    if (isMine(text)) {
      await me().click()
      await expect(drill().getByRole('status')).toHaveText(/^Yes, that was your call\./)
    } else {
      await expect(drill().getByRole('status')).toHaveText('Not your call.', { timeout: 6000 })
    }
  }
  await expect(drill().getByRole('heading', { name: 'Drill complete' })).toBeVisible()
  await expect(drill().locator('.inspizient-done')).toHaveText(/^11 of 12 right( · \d+\.\d s average)?$/)
  // The one miss to go over, and every call a tap away.
  const review = drill().getByRole('region', { name: 'To go over' })
  await expect(review.locator(':scope > ol > li')).toHaveCount(1)
  await expect(review.locator(':scope > ol > li')).toContainText('Not your call: you tapped')
  await review.getByText('Show all 12 calls').click()
  await expect(review.locator('details li')).toHaveCount(12)
  const main = page.getByRole('main')
  await expect(main.getByRole('button', { name: 'Play again' })).toBeVisible()
  // The drill counts towards today's session, which offers its next step.
  await expect(main.getByRole('link', { name: /^Continue: / })).toBeVisible()
})

test('5. #37 Progress shows my reaction times to my calls', async () => {
  // The result keeps the session screen: ✕ leaves it.
  await page.getByRole('link', { name: 'Leave session' }).click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Course' }).click()
  await page.getByRole('main').getByRole('link', { name: /^Progress/ }).click()
  const speed = page.getByRole('main').getByRole('region', { name: 'Speed' })
  await expect(speed.getByText('Inspizient calls').first()).toBeVisible()
})
