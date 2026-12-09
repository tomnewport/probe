import { expect, test, type Locator, type Page } from '@playwright/test'

// #139: "Add to review" sits in the same place on every Phrasebook entry, whatever the
// entry's type or length, at the narrowest phone width we support.
test.use({ viewport: { width: 360, height: 800 } })

const noun = 'der Abgang'
const verb = 'abnehmen'
const phrase = 'Achtung, die Versenkung fährt'

const entry = (page: Page, german: string) =>
  page.locator('.phrasebook-entries li').filter({ has: page.locator('.phrasebook-de', { hasText: german }) }).first()

async function box(locator: Locator) {
  const b = await locator.boundingBox()
  expect(b).not.toBeNull()
  return b!
}

test('Add to review is in one right-hand column, top-aligned with the headword, in both states', async ({ page }) => {
  await page.goto('./#/phrasebook')
  const positions = []
  for (const german of [noun, verb, phrase]) {
    const li = entry(page, german)
    const add = li.getByRole('button', { name: `Add to review: ${german}`, exact: true })
    await expect(add).toBeVisible()
    const button = await box(add)
    const headword = await box(li.locator('.phrasebook-de'))
    const row = await box(li)
    // Beside the text, not wrapped below it: its top lines up with the headword's.
    expect(Math.abs(button.y - headword.y)).toBeLessThan(1)
    // In the row's right-hand edge, and a comfortable touch target.
    expect(Math.abs(button.x + button.width - (row.x + row.width))).toBeLessThan(1)
    expect(button.height).toBeGreaterThanOrEqual(44)
    positions.push({ x: button.x, width: button.width })
  }
  expect(positions[1]).toEqual(positions[0])
  expect(positions[2]).toEqual(positions[0])

  // Once added, the "In review" state keeps the same place and width.
  const li = entry(page, verb)
  await li.getByRole('button', { name: `Add to review: ${verb}`, exact: true }).click()
  const inReview = li.getByRole('button', { name: `In review: ${verb}`, exact: true })
  await expect(inReview).toBeVisible()
  const after = await box(inReview)
  expect({ x: after.x, width: after.width }).toEqual(positions[0])
})

test('At large text sizes the entry text stays readable and the buttons wrap below it', async ({ page }) => {
  await page.goto('./#/phrasebook')
  await page.addStyleTag({ content: 'html { font-size: 200%; }' })
  for (const german of [noun, verb, phrase]) {
    const li = entry(page, german)
    const add = li.getByRole('button', { name: `Add to review: ${german}`, exact: true })
    await expect(add).toBeVisible()
    const text = await box(li.locator('.phrasebook-text'))
    const row = await box(li)
    // The text keeps the row's full width rather than being squeezed out by the button.
    expect(text.width).toBeGreaterThan(row.width * 0.9)
    const button = await box(add)
    expect(button.y).toBeGreaterThanOrEqual(text.y + text.height)
    expect(button.x + button.width).toBeLessThanOrEqual(row.x + row.width + 1)
  }
})

// #138: beside #139's buttons the text column is narrow at 360px. A compound still stays on one
// line, so it never breaks between its parts with no hyphen; the buttons wrap below instead.
test('A long compound stays on one line, and its tooltip does not cover its next part', async ({ page }) => {
  const compound = 'die Textverständlichkeit'
  await page.goto('./#/phrasebook')
  const li = entry(page, compound)
  const parts = li.locator('.word-part')
  await expect(parts).toHaveText(['Text', 'verständlichkeit'])
  const first = await box(parts.nth(0))
  const second = await box(parts.nth(1))
  expect(Math.abs(second.y - first.y)).toBeLessThan(1)
  expect(second.x).toBeGreaterThanOrEqual(first.x + first.width - 1)

  // The word fits in the row and nothing scrolls sideways; the buttons sit below the word.
  const row = await box(li)
  expect(second.x + second.width).toBeLessThanOrEqual(row.x + row.width + 1)
  const add = await box(li.getByRole('button', { name: `Add to review: ${compound}`, exact: true }))
  expect(add.y).toBeGreaterThanOrEqual(first.y + first.height)
  expect(add.x + add.width).toBeLessThanOrEqual(row.x + row.width + 1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)

  // The first part's tooltip opens below the word, clear of both parts. (It is the only one open;
  // once open, its text is inside the headword, so it is found on the page.)
  await parts.nth(0).click()
  const tooltip = page.getByRole('tooltip')
  await expect(tooltip).toHaveText('text')
  // Measured again after the click, which may have scrolled the entry into view.
  const tip = await box(tooltip)
  const named = (de: string) => page.getByRole('button', { name: new RegExp(`^${de}, part of Textverständlichkeit`) })
  for (const part of [await box(named('Text')), await box(named('verständlichkeit'))]) {
    expect(tip.y).toBeGreaterThanOrEqual(part.y + part.height - 0.5)
  }
  expect(tip.x + tip.width).toBeLessThanOrEqual(360)
})

// #138: keeping a compound on one line is for Phrasebook rows only. Elsewhere (e.g. the score
// marking card's large heading) a long compound may wrap between its parts rather than overflow.
test('Outside the Phrasebook a compound may wrap, so it never overflows a narrow card', async ({ page }) => {
  await page.goto('./#/phrasebook')
  const word = entry(page, 'die Textverständlichkeit').locator('.word-breakdown')
  await expect(word).toHaveCSS('white-space', 'nowrap')
  const whiteSpace = await word.evaluate((el) => {
    const card = document.createElement('div')
    card.style.width = '8rem'
    card.append(el.cloneNode(true))
    document.body.append(card)
    const result = getComputedStyle(card.firstElementChild as Element).whiteSpace
    card.remove()
    return result
  })
  expect(whiteSpace).toBe('normal')
})
