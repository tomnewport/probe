import { expect, test } from '@playwright/test'

test('J22: plays and explains the Evening Star score from the downloaded Wagner audio pack', async ({ page, context }) => {
  await page.goto('./')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await page.getByRole('banner').getByLabel('More').click()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: /^Download .+, Wagner audio$/ }).click()
  await expect(page.getByRole('button', { name: /^Downloaded .+, Wagner audio$/ })).toBeVisible()

  await context.setOffline(true)
  try {
    await page.goto('./#/syllabus/wagner.zeichen.abendstern')
    await page.reload()
    const main = page.getByRole('main')
    await expect(main.getByRole('img', { name: /^Score: O du mein holder Abendstern/ })).toBeVisible()
    await expect(main.getByRole('button', { name: 'Marking: p', exact: true })).toBeVisible()
    const audio = main.locator('audio[aria-label="Synthesised score playback"]')
    await expect(audio).toHaveAttribute('src', /content\/audio\/wagner\/abendstern\.mp3$/)
    await main.getByText('Synthesised score playback', { exact: true }).click()
    await audio.evaluate((el: HTMLAudioElement) => el.play())
    await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeGreaterThan(0.1)
    expect(await audio.evaluate((el: HTMLAudioElement) => el.duration)).toBeGreaterThan(20)

    await main.getByRole('button', { name: 'Marking: pp', exact: true }).click()
    const marking = main.getByRole('region', { name: 'sehr leise', exact: true })
    await expect(marking).toContainText('very softly')
    await expect(marking).toContainText('Hier bitte sehr leise singen')
    await marking.getByRole('button', { name: 'Add to review: sehr leise', exact: true }).click()
    await expect(marking.getByRole('button', { name: 'In review: sehr leise', exact: true })).toBeVisible()

    await expect(main.getByRole('button', { name: 'Done', exact: true })).toBeHidden()
    await main.getByRole('button', { name: 'Marking: p', exact: true }).click()
    await main.getByRole('button', { name: 'Marking: leiser', exact: true }).click()

    const player = await audio.elementHandle()
    await main.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(main.getByRole('heading', { name: 'Lesson complete', exact: true })).toBeVisible()
    expect(await player!.evaluate((el: HTMLAudioElement) => el.paused)).toBe(true)
  } finally {
    await context.setOffline(false)
  }
})
