import { expect, test } from '@playwright/test'

test('J17 #169: a conversation reply gets grammar feedback offline, apart from the self-grade', async ({ page, context }, testInfo) => {
  await page.goto('./')
  await page.goto('./#/syllabus/ankommen.kbb.gespraech')
  const main = page.getByRole('main')

  // Through the scene that may introduce the first prompt.
  // The field is labelled by the turn's English task.
  const reply = main.getByPlaceholder('Reply in German')
  for (let step = 0; step < 20 && !(await reply.isVisible()); step++) {
    const next = main.getByRole('button', { name: /^(Next|Continue|Start)/ }).first()
    if (await next.isVisible()) await next.click()
    else await page.waitForTimeout(200)
  }
  await expect(reply).toBeVisible()
  await expect(reply).not.toHaveAttribute('inputmode', 'none')
  await expect(main.getByRole('group', { name: 'Keyboard' })).toBeHidden()
  await expect(main.getByRole('button', { name: 'Record', exact: true })).toBeVisible()
  await reply.fill('Ich habe das Foto auf meinem Handy und kann Ihnen auch eine Kopie schicken. '.repeat(5))
  const wraps = await reply.evaluate((field) => field.scrollWidth <= field.clientWidth && field.scrollHeight > field.clientHeight)
  expect(wraps).toBe(true)

  // The check runs on the device: no connection needed.
  await context.setOffline(true)
  await reply.fill('Ja, um meinen Handy')
  await main.getByRole('button', { name: 'Send' }).click()

  const grammar = main.locator('.conversation-grammar')
  await expect(grammar.getByText('Grammar check')).toBeVisible()
  await expect(grammar.locator('del')).toHaveText('um meinen Handy')
  await expect(grammar.locator('ins')).toHaveText('um mein Handy')
  await expect(grammar).toContainText('neuter (das Handy)')
  await expect(grammar).toContainText('Suggested: Ja, um mein Handy')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${testInfo.project.name}.png`, fullPage: true })

  // The model answers and self-grade still decide how it went, and the lesson goes on.
  await expect(main.locator('.conversation-models li')).toHaveCount(2)
  const grade = main.getByRole('group', { name: 'How did you do?' })
  await grade.getByRole('button', { name: 'Understood' }).click()
  await expect(main.getByRole('group', { name: 'Continue with:' }).or(main.getByText('Conversation complete.'))).toBeVisible()
  await context.setOffline(false)
})
