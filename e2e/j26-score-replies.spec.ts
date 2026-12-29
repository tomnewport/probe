import { readFileSync } from 'node:fs'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import type { ScoreMap } from '../src/score/map'

/**
 * J26: marking a change into the score, and sorting out a different edition (Speed drills).
 * Spec: docs/journeys/j26-score-replies.md.
 *
 * One test per journey step, run in order on one page. Speech synthesis is stubbed to record
 * what the conductor says, so the test works each answer out from that and the score's map, and
 * marks it with real taps on the score.
 */

test.describe.configure({ mode: 'serial' })

type Win = { __said: string[] }

const load = (name: string) => JSON.parse(readFileSync(new URL(`../content/scores/${name}/map.json`, import.meta.url), 'utf8')) as ScoreMap
const maps: Record<string, ScoreMap> = { Abendlied: load('abendlied'), Abendstern: load('tannhauser-abendstern') }

let context: BrowserContext
let page: Page
const errors: string[] = []

const drill = () => page.locator('.place-drill')
const button = (name: string | RegExp) => drill().getByRole('button', { name, exact: typeof name === 'string' })
const lastSaid = () => page.evaluate(() => (window as unknown as Win).__said.at(-1) ?? '')

/** The map of the excerpt on screen. */
async function shownMap(): Promise<ScoreMap> {
  const label = (await drill().getByRole('img', { name: /^Score: / }).getAttribute('aria-label'))!
  return maps[label.includes('Abendstern') ? 'Abendstern' : 'Abendlied']
}

/** Taps the score at a point in the map's units. */
async function tap(map: ScoreMap, x: number, y: number) {
  const score = drill().getByRole('img', { name: /^Score: / })
  await score.scrollIntoViewIfNeeded()
  const box = (await score.boundingBox())!
  await page.mouse.click(box.x + (x / map.viewBox[2]) * box.width, box.y + (y / map.viewBox[3]) * box.height)
}

const tapBar = (map: ScoreMap, n: string) => {
  const [x, y, w, h] = map.bars.find((b) => b.n === n)!.box
  return tap(map, x + w / 2, y + h / 2)
}
const noteOf = (map: ScoreMap, word: string) => map.words.find((w) => w.text === word)!.notes
/** Taps a word, on the lyrics under its note. */
const tapWord = (map: ScoreMap, word: string, last: boolean) => {
  const [x, y] = noteOf(map, word).at(last ? -1 : 0)!.box
  return tap(map, x + 12, y + 50)
}

/** Makes the change one sentence of the conductor's asks for. */
async function carryOut(map: ScoreMap, sentence: string) {
  const word = /„(.+)“/.exec(sentence)?.[1]
  const [from, to] = [...sentence.matchAll(/Takt (\d+)/g)].map((m) => m[1])
  if (/ausradieren/.test(sentence)) {
    await button('radieren (rub out)').click()
    if (/Strich/.test(sentence)) {
      const [x, y] = map.bars.find((b) => b.n === from)!.staff
      return tap(map, x + 200, y - 20)
    }
    // The breath from the keyboard, as marks are also focusable; the fermata with a tap on it.
    if (/Atem/.test(sentence)) return button(`Pencil mark: Breath after “${word}”`).press('Enter')
    const [note] = noteOf(map, word!)
    return tap(map, note.box[0] + 11, map.bars.find((b) => b.n === note.bar)!.staff[1] - 30)
  }
  if (/Strich/.test(sentence)) {
    await button('Strich (cut)').click()
    await tapBar(map, from)
    await expect(drill().locator('.mark-drill-hint')).toHaveText('Now tap the last bar of the cut.')
    return tapBar(map, to)
  }
  if (/atmen/.test(sentence)) {
    await button('Atem (breath)').click()
    return tapWord(map, word!, true)
  }
  if (/Fermate/.test(sentence)) {
    await button('Fermate (fermata)').click()
    return tapWord(map, word!, false)
  }
  const tool = /piano/.test(sentence) ? 'p (piano)' : /forte/.test(sentence) ? 'f (forte)' : /Crescendo/.test(sentence) ? 'cresc. (crescendo)' : 'dim. (diminuendo)'
  await button(tool).click()
  return tapBar(map, from)
}

test.beforeAll(async ({ browser }, testInfo) => {
  context = await browser.newContext(testInfo.project.use)
  await context.addInitScript(() => {
    const w = window as unknown as Win
    w.__said = []
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        speak(u: SpeechSynthesisUtterance) {
          w.__said.push(u.text)
          setTimeout(() => u.dispatchEvent(new Event('end')), 50)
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

test('1. #45 Mark it in: the conductor speaks, then the score and the pencil tools appear', async () => {
  await page.goto('./#/speed')
  await page.getByRole('link', { name: 'Play: Mark it in', exact: true }).click()
  await expect(page).toHaveURL(/#\/speed\/mark-it-in$/)
  await expect(drill().getByRole('img', { name: /^Score: / })).toBeVisible()
  await expect(drill().getByRole('group', { name: 'Pencil tools' }).getByRole('button')).toHaveCount(8)
  // Heard, so not written out.
  expect(await lastSaid()).not.toBe('')
  await expect(drill()).not.toContainText(await lastSaid())
})

test('2. #45 Checking an unmarked score shows what was said and what is missing, then the read-back', async () => {
  const text = await lastSaid()
  await button('Check').click()
  await expect(drill().locator('.place-drill-said')).toContainText(text)
  await expect(drill().locator('.mark-drill-verdicts .is-wrong')).toHaveCount(1)
  await expect(button('Compare')).toBeFocused()
  await button('Compare').click()
  await expect(drill().locator('.mark-drill-model')).toHaveText(/^Also: /)
  await button('Continue').click()
})

test('3. #45 Doing what is asked, by tapping the score, is right every time', async () => {
  test.setTimeout(60_000)
  for (let n = 2; n <= 6; n++) {
    await expect(drill().locator('.place-drill-progress')).toHaveText(`Instruction ${n} of 6`)
    await expect(button('Check')).toBeVisible()
    const map = await shownMap()
    for (const sentence of (await lastSaid()).split(' Und ')) await carryOut(map, sentence)
    await button('Check').click()
    await expect(drill().locator('.mark-drill-verdicts .is-right').first()).toBeVisible()
    await expect(drill().locator('.mark-drill-verdicts .is-wrong')).toHaveCount(0)
    await button('Compare').click()
    await button('Continue').click()
  }
  await expect(drill().locator('.place-drill-done')).toHaveText(/^5 of 6 right · \d+\.\d s average$/)
  await expect(page.getByRole('main').getByRole('button', { name: 'Play again' })).toBeVisible()
})

test('4. #46 Which edition? The conductor names a place my score doesn’t have, and I pick a reply', async () => {
  await page.goto('./#/speed/which-edition')
  await expect(drill().getByRole('group', { name: 'What do you say?' }).getByRole('button')).toHaveCount(4)
  await drill().getByRole('button', { name: /^Ja, / }).click()
  await expect(drill().locator('.edition-drill-reason')).toHaveText(/^Your score has no (bar|figure|letter) /)
  await expect(drill().locator('.place-drill-said')).toContainText(await lastSaid())
  await button('Continue').click()
})

test('5. #46 Asking for the text, or giving my own bar number, sorts it out', async () => {
  for (let n = 2; n <= 6; n++) {
    await expect(drill().locator('.place-drill-progress')).toHaveText(`Question ${n} of 6`)
    await expect(drill().getByRole('group', { name: 'What do you say?' })).toBeVisible()
    const map = await shownMap()
    const text = await lastSaid()
    const word = /„(.+)“/.exec(text)?.[1]
    const offset = /(einen|zwei|drei)? ?(?:Takte?)? ?(nach|vor|bei) (?:Buchstabe|Ziffer) A/.exec(text)
    let mine: string | undefined
    if (word) mine = map.words.find((w) => w.text === word)!.bars[0]
    else if (offset) {
      const count = { einen: 1, zwei: 2, drei: 3 }[offset[1]] ?? 0
      mine = String(Number(map.rehearsalMarks[0].bar) + (offset[2] === 'vor' ? -count : count))
    }
    await drill().getByRole('button', { name: mine ? `Bei mir ist das Takt ${mine}.` : /Text|Wort/ }).click()
  }
  await expect(drill().locator('.place-drill-done')).toHaveText(/^5 of 6 right/)
})

test('6. Progress shows my times for both drills', async () => {
  await page.getByRole('link', { name: 'Leave session' }).click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Course' }).click()
  await page.getByRole('main').getByRole('link', { name: /^Progress/ }).click()
  const speed = page.getByRole('main').getByRole('region', { name: 'Speed' })
  await expect(speed.getByText('Mark it in, two marks').first()).toBeVisible()
  await expect(speed.getByText('Which edition?, asking').first()).toBeVisible()
})
