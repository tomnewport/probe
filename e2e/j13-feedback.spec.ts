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

async function write(text: string) {
  await dialog().getByRole('textbox', { name: 'Your feedback' }).fill(text)
  await dialog().getByRole('button', { name: 'Next' }).click()
  await expect(dialog().getByRole('heading', { name: 'Check your feedback' })).toBeVisible()
}

test('1. #85 The first visit explains feedback and the free GitHub account, until dismissed', async () => {
  await page.goto('./')
  const intro = page.getByRole('complementary', { name: 'About feedback' })
  await expect(intro).toBeVisible()
  await expect(intro).toContainText('Feedback is important to keep improving the app')
  await expect(intro).toContainText('needs a GitHub account. GitHub is where most software projects coordinate their development, and an account is free.')
  await intro.getByRole('button', { name: 'Got it' }).click()
  await expect(intro).toBeHidden()
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  await expect(intro).toBeHidden()
})

test('2. #85 In a lesson, Feedback asks general or on screen, then the type, then text that can’t be empty', async () => {
  await nav('Syllabus').click()
  await main().getByRole('link', { name: /Probe/ }).first().click()
  await main().getByRole('link', { name: /^Start\s*: Markings in the score$/ }).click()
  await expect(main().getByRole('button', { name: 'Marking: zurückhaltend' })).toBeVisible()

  await page.getByRole('banner').getByRole('button', { name: 'Feedback' }).click()
  await expect(dialog().getByRole('heading', { name: 'Send feedback' })).toBeVisible()
  await dialog().getByRole('button', { name: 'General feedback' }).click()
  await expect(dialog().getByRole('radio')).toHaveCount(6)
  await chooseType('A mistake in the language')

  await dialog().getByRole('button', { name: 'Next' }).click()
  await expect(dialog().getByRole('alert')).toHaveText('Write your feedback to continue.')
  await expect(dialog().getByRole('heading', { name: 'What feedback would you like to give?' })).toBeVisible()
  await write('“Ruhig” should be explained as calm, not quiet.')
})

test('3. #85 The preview shows what will be posted publicly, then GitHub opens with it filled in', async () => {
  const preview = dialog().locator('pre')
  await expect(dialog()).toContainText('posted publicly on GitHub')
  await expect(dialog()).toContainText('needs a GitHub account')
  await expect(preview).toContainText('[Feedback] A mistake in the language: “Ruhig” should be explained')
  await expect(preview).toContainText('- Lesson: `probe.partitur.zeichen`')
  await expect(preview).toContainText('- Screen: `#/syllabus/probe.partitur.zeichen`')
  await expect(preview).toContainText('App state')
  const shown = await preview.textContent()
  await dialog().getByRole('button', { name: 'Open GitHub to send' }).click()

  const [url] = await opened()
  expect(url.length).toBeLessThanOrEqual(8000)
  const link = new URL(url)
  expect(`${link.origin}${link.pathname}`).toBe('https://github.com/tomnewport/probe/issues/new')
  expect(link.searchParams.get('template')).toBe('feedback-language.md')
  expect(link.searchParams.get('body')).toContain('“Ruhig” should be explained as calm, not quiet.')
  expect(`${link.searchParams.get('title')}\n\n${link.searchParams.get('body')}`).toBe(shown)

  await expect(dialog().getByRole('heading', { name: 'Finish on GitHub' })).toBeVisible()
  await expect(dialog()).toContainText('If GitHub opened with a blank title or description')
  await dialog().getByRole('button', { name: 'Copy title' }).click()
  expect(await clipboardText()).toBe(link.searchParams.get('title'))
  await dialog().getByRole('button', { name: 'Copy description' }).click()
  expect(await clipboardText()).toBe(link.searchParams.get('body'))

  // Returning after dismissing the dialog still brings back the same draft.
  await page.keyboard.press('Escape')
  await page.getByRole('banner').getByRole('button', { name: 'Feedback' }).click()
  expect(await preview.textContent()).toBe(shown)
  await dialog().getByRole('button', { name: 'Close' }).click()
  await expect(dialog()).toBeHidden()
})

test('4. #85 Feedback about something on screen: tapping a marking selects it without opening it', async () => {
  await page.getByRole('banner').getByRole('button', { name: 'Feedback' }).click()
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
  await expect(dialog().locator('pre')).toContainText('**About:** Something on screen')
  await expect(dialog().locator('pre')).toContainText('- Text: `Marking: zurückhaltend`')
})

test('5. #85 Offline, it says so and keeps the feedback; back online it sends', async () => {
  await context.setOffline(true)
  await dialog().getByRole('button', { name: 'Open GitHub to send' }).click()
  await expect(dialog().getByRole('status')).toContainText('You’re offline. Your feedback is kept here')
  expect(await opened()).toHaveLength(1)
  await expect(dialog().locator('pre')).toContainText('Not sure whether this means slower or quieter.')

  await context.setOffline(false)
  await dialog().getByRole('button', { name: 'Open GitHub to send' }).click()
  const urls = await opened()
  expect(urls).toHaveLength(2)
  expect(new URL(urls[1]).searchParams.get('template')).toBe('feedback-confusing.md')
  expect(new URL(urls[1]).searchParams.get('body')).toContain('Not sure whether this means slower or quieter.')
})


test('6. An oversized draft opens a short link and can be copied even if clipboard access fails', async () => {
  await dialog().getByRole('button', { name: 'Close' }).click()
  await page.getByRole('banner').getByRole('button', { name: 'Feedback' }).click()
  await dialog().getByRole('button', { name: 'General feedback' }).click()
  await chooseType('A bug in the app')
  const text = '界'.repeat(1000)
  await write(text)
  await expect(dialog()).toContainText('This draft is too long to fill in automatically')
  await dialog().getByRole('button', { name: 'Open GitHub to send' }).click()
  const [,, url] = await opened()
  const link = new URL(url)
  expect([...link.searchParams]).toEqual([['template', 'feedback-bug.md']])

  await page.evaluate(() => { (window as unknown as { __denyClipboard: boolean }).__denyClipboard = true })
  await dialog().getByRole('button', { name: 'Copy description' }).click()
  const description = dialog().getByRole('textbox', { name: 'Description' })
  await expect(description).toBeFocused()
  const draft = await description.inputValue()
  expect(draft).toContain(text)
  expect(await description.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, draft.length])
})
