import { expect, test } from '@playwright/test'

test('J20: learns about a new theatre term, then reopens its card in reviews offline', async ({ page, context }, testInfo) => {
  await page.goto('./')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await page.goto('./#/syllabus/ankommen.dispo.vocab')

  const main = page.getByRole('main')
  const info = main.getByRole('article', { name: 'die Dispo', exact: true })
  const infoButton = main.getByRole('button', { name: 'About die Dispo', exact: true })
  const next = main.getByRole('button', { name: 'Continue', exact: true })
  const choices = main.getByRole('group', { name: 'Choose the English' })

  await expect(info).toBeVisible()
  await expect(info).toContainText('who is needed, when, where, and for what')
  await expect(info).toContainText('Dispo is short for Disposition')
  await expect(choices).toHaveCount(0)
  await next.click()
  await expect(info).toBeHidden()
  await expect(infoButton).toHaveAttribute('aria-expanded', 'false')
  await choices.getByRole('button', { name: 'daily schedule', exact: true }).click()
  await next.click()
  await expect(main.locator('.flashcards-prompt')).toHaveText('der Probenplan')

  // Mid-lesson the tab bar is hidden: leave the session first.
  await page.getByRole('link', { name: 'Leave session' }).click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Phrasebook' }).click()
  await main.getByLabel('Search German or English').fill('Dispo')
  const item = main.getByRole('listitem').filter({
    has: page.getByRole('button', { name: 'About die Dispo', exact: true }),
  })
  await infoButton.press('Enter')
  await expect(infoButton).toHaveAttribute('aria-expanded', 'true')
  await expect(info).toContainText('Tagesdispo')
  if (testInfo.project.name === 'phone') {
    const row = await item.boundingBox()
    const card = await info.boundingBox()
    expect(card!.width).toBeGreaterThanOrEqual(row!.width - 1)
  }
  await item.getByRole('button', { name: 'Add to review: die Dispo', exact: true }).click()
  await expect(item.getByRole('button', { name: 'In review: die Dispo', exact: true })).toBeVisible()

  await context.setOffline(true)
  try {
    await page.goto('./#/reviews')
    await page.reload()
    const prompt = main.locator('.flashcards-prompt')
    const answer = main.getByRole('textbox')
    await expect(prompt).toHaveText('die Dispo')
    await expect(infoButton).toHaveCount(0)
    await answer.fill('the daily schedule')
    await expect(main.locator('.typed-answer-feedback')).toHaveText('Correct')
    await expect(info).toBeHidden()
    await infoButton.press('Enter')
    await expect(info).toBeVisible()
    await expect(info).toContainText('Tagesdispo')
    await next.click()

    await expect(prompt).toHaveText('the daily schedule')
    await expect(infoButton).toHaveCount(0)
    await answer.fill('die Dispo')
    await expect(infoButton).toBeVisible()
    await next.click()
    await expect(main.getByText('2 cards reviewed', { exact: true })).toBeVisible()
  } finally {
    await context.setOffline(false)
  }
})
