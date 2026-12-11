import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

/**
 * J11: Souffleur after the first grammar lesson (bonus round). Spec: docs/journeys/j11-souffleur.md.
 *
 * One test per journey step, run in order on one page. The right form for a line is found from
 * the taught pattern's sentences in the content bundle, so the test doesn't depend on which
 * lines the round draws.
 */

test.describe.configure({ mode: 'serial' })

type Pattern = { id: string; examples: { de: string }[]; variations: { answers: string[] }[] }
type Bundle = { lessons: { id: string; title: string; type: string; itemIds: string[] }[]; grammar: Pattern[] }
const bundle = JSON.parse(readFileSync(new URL('../content/bundle.json', import.meta.url), 'utf8')) as Bundle
const lesson = bundle.lessons.find((l) => l.type === 'grammar')!
const pattern = bundle.grammar.find((g) => g.id === lesson.itemIds[0])!
const taughtLines = new Set([...pattern.examples.map((e) => e.de), ...pattern.variations.map((v) => v.answers[0])])

let context: BrowserContext
let page: Page
const errors: string[] = []

const game = () => page.locator('.minigame')
const line = () => game().locator('.souffleur-line')
const options = () => game().getByRole('group', { name: 'Choose the missing word' }).getByRole('button')

/** The text around the gap in the line shown now. */
async function around(): Promise<[string, string]> {
  return line().evaluate((el) => {
    const gap = el.querySelector('.souffleur-gap')!
    const text = (nodes: Node[]) => nodes.map((n) => n.textContent ?? '').join('')
    const nodes = [...el.childNodes]
    const i = nodes.indexOf(gap)
    return [text(nodes.slice(0, i)), text(nodes.slice(i + 1))]
  })
}

/** The option that makes the line one of the taught sentences. */
async function rightForm(): Promise<string> {
  const [before, after] = await around()
  for (const form of await options().allTextContents()) if (taughtLines.has(before + form + after)) return form
  throw new Error(`No option completes "${before}___${after}"`)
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

test('1. #52 Before any grammar lesson, Souffleur says where its lines come from', async () => {
  await page.goto('./#/speed')
  await page.getByRole('link', { name: 'Play: Souffleur', exact: true }).click()
  await expect(page).toHaveURL(/#\/speed\/souffleur$/)
  await expect(game().getByText(/Finish a Grammatik lesson first/)).toBeVisible()
  await expect(game().locator('img.souffleur-toni')).toBeVisible()
  await expect(options()).toHaveCount(0)
})

test('2. #52 The link leads to the Grammatik lessons, and the first one can be completed', async () => {
  await game().getByRole('link', { name: 'Grammatik lessons' }).click()
  await expect(page).toHaveURL(/#\/syllabus\/grammatik$/)
  await page.getByRole('link', { name: new RegExp(`^Start ?: ${lesson.title}$`) }).click()
  await playLesson(page.getByRole('main'))
})

test('3. #52 Souffleur now shows a gapped line from that lesson, Toni, four forms and a timer', async () => {
  await page.goto('./#/speed')
  await page.getByRole('link', { name: 'Play: Souffleur', exact: true }).click()
  await expect(options()).toHaveCount(4)
  await expect(game().locator('img.souffleur-toni')).toBeVisible()
  await expect(game().getByRole('timer')).toHaveText(/^\d+ s$/)
  await expect(line()).toHaveAttribute('lang', 'de')
  await expect(game().locator('.souffleur-count')).toHaveText(/^Line 1 of \d+$/)
  // It is one of the taught sentences with a form missing.
  await rightForm()
})

test('4. #52 A wrong form: Toni prompts the whole line, then Continue', async () => {
  const right = await rightForm()
  const [before, after] = await around()
  const wrong = (await options().allTextContents()).find((o) => o !== right)!
  await options().filter({ hasText: new RegExp(`^${wrong}$`) }).click()
  await expect(game().getByRole('status').filter({ hasText: 'Toni prompts' })).toHaveText(
    `Not „${wrong}“. Toni prompts: „${before}${right}${after}“`,
  )
  await expect(line()).toHaveText(before + right + after)
  const cont = game().getByRole('button', { name: 'Continue' })
  await expect(cont).toBeFocused()
  await cont.click()
  await expect(game().locator('.souffleur-count')).toHaveText(/^Line 2 of \d+$/)
})

test('5. #52 Right forms score, and the round ends with the final score', async () => {
  const result = page.getByText(/^Final score: \d+$/)
  for (let i = 0; i < 20 && !(await result.isVisible()); i++) {
    const count = (await game().locator('.souffleur-count').textContent())!
    const [before, after] = await around()
    const right = await rightForm()
    await options().filter({ hasText: new RegExp(`^${right}$`) }).click()
    await expect(line()).toHaveText(before + right + after)
    await expect(game().getByRole('status').filter({ hasText: 'Richtig' })).toHaveText(/^Richtig: .* \+\d+$/)
    // The next line, or the end of the round.
    // The count is in the header while the round is under way (the game's own is hidden then).
    await expect(game().locator('.souffleur-count').filter({ hasNotText: count }).or(result)).toBeAttached()
  }
  await expect(result).toBeVisible()
  expect(Number((await result.textContent())!.match(/\d+/)![0])).toBeGreaterThan(0)
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible()
})

/**
 * Plays a pattern lesson like a learner who knows nothing at first: says "I don't know",
 * remembers the answer that is revealed, and types it when the prompt comes back. Stops on the
 * checkpoint's "Lesson complete".
 */
async function playLesson(root: Locator) {
  const done = root.getByRole('heading', { name: /^Lesson complete$/ })
  const known = new Map<string, string>()
  for (let step = 0; step < 200; step++) {
    if (await done.isVisible()) return
    const start = root.getByRole('button', { name: 'Start variations' })
    const cont = root.getByRole('button', { name: 'Continue' })
    const field = root.getByRole('textbox').and(root.locator(':not([readonly]):not([disabled])'))
    await expect(start.or(cont).or(field).or(done).first()).toBeVisible()
    if (await done.isVisible()) return
    if (await start.isVisible()) {
      await start.click()
      continue
    }
    if (await cont.isVisible()) {
      await cont.click()
      continue
    }
    const prompt = (await root.locator('.flashcards-prompt').textContent()) ?? ''
    const answer = known.get(prompt)
    if (answer) {
      // The field is replaced once the answer is accepted, so hold on to this one.
      const input = (await field.elementHandle())!
      await input.fill(answer)
      // Accepted on the keystroke that makes it correct; otherwise Enter commits it.
      if (await input.evaluate((el) => el.isConnected && !(el as HTMLInputElement).readOnly)) await input.press('Enter')
    } else {
      await root.getByRole('button', { name: "I don't know" }).click()
      known.set(prompt, (await root.getByRole('status').locator('strong').last().textContent()) ?? '')
    }
  }
  throw new Error('Gave up after 200 steps')
}
