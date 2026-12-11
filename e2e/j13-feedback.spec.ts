import { expect, test, type BrowserContext, type Page } from '@playwright/test'

/**
 * J13: sending feedback from a lesson. Spec: docs/journeys/j13-feedback.md.
 *
 * One test per journey step, run in order on one page, at phone and desktop sizes. GitHub is
 * never loaded: window.open is replaced so the test can read the link the app would open.
 */

test.describe.configure({ mode: 'serial' })

let context: BrowserContext
let page: Page
const errors: string[] = []

const main = () => page.getByRole('main')
const nav = (name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name })
const dialog = () => page.getByRole('dialog')
const opened = () => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)
const clipboardText = () => page.evaluate(() => (window as unknown as { __copied: string }).__copied)

test.beforeAll(async ({ browser }, testInfo) => {
  context = await browser.newContext(testInfo.project.use)
  await context.addInitScript(() => {
    const w = window as unknown as { __opened: string[]; __copied: string; __denyClipboard: boolean }
    w.__opened = []
    Object.defineProperty(navigator, 'clipboard', { value: {
      async writeText(text: string) {
        if (w.__denyClipboard) throw new Error('Clipboard unavailable')
        w.__copied = text
      },
    } })
    window.open = (url?: string | URL) => {
      w.__opened.push(String(url))
      return null
    }
  })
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

async function chooseType(name: string) {
  await expect(dialog().getByRole('heading', { name: 'What are you reporting?' })).toBeVisible()
  await dialog().getByRole('radio', { name }).check()
  await dialog().getByRole('button', { name: 'Next' }).click()
}

/** Opens Feedback from the header. */
async function openFeedback() {
  await page.getByRole('banner').getByRole('button', { name: 'Feedback' }).click()
}

async function write(text: string) {
  await dialog().getByRole('textbox', { name: 'Your feedback' }).fill(text)
  await dialog().getByRole('button', { name: 'Next' }).click()
  await expect(dialog().getByRole('heading', { name: 'Check your feedback' })).toBeVisible()
}

test('1. #85 Feedback is a header control beside the ⋯ menu, with no notice in the way on first open', async () => {
  await page.goto('./')
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'About feedback' })).toHaveCount(0)
  const feedback = page.getByRole('banner').getByRole('button', { name: 'Feedback' })
  await expect(feedback).toBeVisible()
  // Just before the ⋯ menu.
  const [f, more] = await Promise.all([feedback.boundingBox(), page.getByRole('banner').getByLabel('More').boundingBox()])
  expect(f!.x + f!.width).toBeLessThanOrEqual(more!.x + 1)
})

test('2. #85 In a lesson, Feedback asks general or on screen, then the type, then text that can’t be empty', async () => {
  await nav('Course').click()
  await main().getByRole('link', { name: /Probe/ }).first().click()
  await main().getByRole('link', { name: /^Start\s*: Markings in the score$/ }).click()
  await expect(main().getByRole('button', { name: 'Marking: zurückhaltend' })).toBeVisible()

  await openFeedback()
  await expect(dialog().getByRole('heading', { name: 'Send feedback' })).toBeVisible()
  const general = dialog().getByRole('button', { name: 'General feedback' })
  const onScreen = dialog().getByRole('button', { name: 'About something on screen' })
  const close = dialog().getByRole('button', { name: 'Close feedback' })
  await expect(dialog().getByRole('button')).toHaveCount(3)
  const [first, second, closeBox] = await Promise.all([general.boundingBox(), onScreen.boundingBox(), close.boundingBox()])
  expect(first).toMatchObject({ x: second!.x, width: second!.width })
  expect(first!.y + first!.height).toBeLessThan(second!.y)
  expect(closeBox!.y + closeBox!.height).toBeLessThan(first!.y)
  await close.click()
  await expect(dialog()).toBeHidden()
  await expect(page.getByRole('banner').getByRole('button', { name: 'Feedback' })).toBeFocused()
  await openFeedback()
  await general.click()
  await expect(dialog().getByRole('radio')).toHaveCount(6)
  await chooseType('A mistake in the language')

  await dialog().getByRole('button', { name: 'Next' }).click()
  await expect(dialog().getByRole('alert')).toHaveText('Write your feedback to continue.')
  await expect(dialog().getByRole('heading', { name: 'What feedback would you like to give?' })).toBeVisible()
  await write('“Ruhig” should be explained as calm, not quiet.')
})

test('3. #85 The preview shows what will be posted publicly, then GitHub opens with it filled in', async () => {
  const preview = dialog().locator('pre').first()
  await expect(dialog()).toContainText('public when you submit it there')
  await expect(dialog()).toContainText('needs a GitHub account')
  await expect(preview).toContainText('[Feedback] A mistake in the language: “Ruhig” should be explained')
  await expect(preview).toContainText('- Lesson: `probe.partitur.zeichen`')
  await expect(preview).toContainText('- Screen: `#/syllabus/probe.partitur.zeichen`')
  await expect(preview).toContainText('Decode diagnostics')
  await dialog().getByText('Full diagnostics', { exact: true }).click()
  await expect(dialog().locator('details pre')).toContainText('"lessonActive": true')
  const shown = await preview.textContent()
  await dialog().getByRole('button', { name: 'Open GitHub draft' }).click()

  const [url] = await opened()
  expect(url.length).toBeLessThanOrEqual(8000)
  const link = new URL(url)
  expect(`${link.origin}${link.pathname}`).toBe('https://github.com/tomnewport/probe/issues/new')
  expect(link.searchParams.get('template')).toBe('feedback-language.md')
  expect(link.searchParams.get('body')).toContain('“Ruhig” should be explained as calm, not quiet.')
  expect(`${link.searchParams.get('title')}\n\n${link.searchParams.get('body')}`).toBe(shown)

  await expect(dialog().getByRole('heading', { name: 'Finish on GitHub' })).toBeVisible()
  await expect(dialog()).toContainText('If the title or description is blank')
  await dialog().getByRole('button', { name: 'Copy title' }).click()
  expect(await clipboardText()).toBe(link.searchParams.get('title'))
  await dialog().getByRole('button', { name: 'Copy description' }).click()
  expect(await clipboardText()).toBe(link.searchParams.get('body'))

  // Returning after dismissing the dialog still brings back the same draft.
  await page.keyboard.press('Escape')
  await openFeedback()
  expect(await preview.textContent()).toBe(shown)
  await dialog().getByRole('button', { name: 'Close' }).click()
  await expect(dialog()).toBeHidden()
})

test('4. #85 Feedback about something on screen: tapping a marking selects it without opening it', async () => {
  await openFeedback()
  await dialog().getByRole('button', { name: 'About something on screen' }).click()
  const bar = page.getByRole('region', { name: 'Choose what your feedback is about' })
  await expect(bar).toContainText('Tap the part of the screen your feedback is about.')
  await expect(dialog()).toBeHidden()

  await main().getByRole('button', { name: 'Marking: zurückhaltend' }).click()
  await expect(bar).toBeHidden()
  await expect(main().getByRole('region', { name: 'zurückhaltend' })).toBeHidden()
  await expect(dialog().getByRole('heading', { name: 'Is this the right part?' })).toBeVisible()
  await expect(dialog()).toContainText('Marking: zurückhaltend')
  await dialog().getByRole('button', { name: 'Yes, use this' }).click()
  await chooseType('Something confusing')
  await write('Not sure whether this means slower or quieter.')
  await expect(dialog().locator('pre').first()).toContainText('**About:** Something on screen')
  await expect(dialog().locator('pre').first()).toContainText('- Text: `Marking: zurückhaltend`')
})

test('5. #85 Offline, it says so and keeps the feedback; back online it sends', async () => {
  await context.setOffline(true)
  await dialog().getByRole('button', { name: 'Open GitHub draft' }).click()
  await expect(dialog().getByRole('status')).toContainText('You’re offline. Your feedback is kept here')
  expect(await opened()).toHaveLength(1)
  await expect(dialog().locator('pre').first()).toContainText('Not sure whether this means slower or quieter.')

  await context.setOffline(false)
  await dialog().getByRole('button', { name: 'Open GitHub draft' }).click()
  const urls = await opened()
  expect(urls).toHaveLength(2)
  expect(new URL(urls[1]).searchParams.get('template')).toBe('feedback-confusing.md')
  expect(new URL(urls[1]).searchParams.get('body')).toContain('Not sure whether this means slower or quieter.')
})


test('6. An oversized draft prefills an excerpt and the full version can be copied even if clipboard access fails', async () => {
  await dialog().getByRole('button', { name: 'Close' }).click()
  await openFeedback()
  await dialog().getByRole('button', { name: 'General feedback' }).click()
  await chooseType('A bug in the app')
  const text = '界'.repeat(1000)
  await write(text)
  await expect(dialog()).toContainText('The GitHub draft starts with an excerpt')
  await dialog().getByRole('button', { name: 'Open GitHub draft' }).click()
  const [,, url] = await opened()
  const link = new URL(url)
  expect(link.searchParams.get('template')).toBe('feedback-bug.md')
  expect(link.searchParams.get('title')).toContain('界')
  const excerpt = link.searchParams.get('body')!
  expect(excerpt).toContain('界'.repeat(200))
  expect(excerpt).toContain('Feedback shortened')
  expect(excerpt).not.toContain(text)
  expect(url.length).toBeLessThanOrEqual(6000)
  expect(await dialog().locator('pre').first().textContent()).toBe(`${link.searchParams.get('title')}\n\n${excerpt}`)

  await page.evaluate(() => { (window as unknown as { __denyClipboard: boolean }).__denyClipboard = true })
  await dialog().getByRole('button', { name: 'Copy full description' }).click()
  const description = dialog().getByRole('textbox', { name: 'Description' })
  await expect(description).toBeFocused()
  const draft = await description.inputValue()
  expect(draft).toContain(text)
  expect(await description.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, draft.length])
})

test('7. The decoder recovers the report context from a copied draft link', async () => {
  const [url] = await opened()
  await page.goto('./feedback-decoder.html')
  await page.getByRole('textbox', { name: 'Feedback diagnostics' }).fill(url)
  await page.getByRole('button', { name: 'Decode' }).click()
  const decoded = page.getByLabel('Decoded diagnostics')
  await expect(decoded).toContainText('"lessonId": "probe.partitur.zeichen"')
  await expect(decoded).toContainText('"lessonActive": true')
})
