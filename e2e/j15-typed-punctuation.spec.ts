import { expect, test } from '@playwright/test'

test('J15 #172: accepts punctuation variants, types on Probe\'s keyboard and saves hint preferences in typed reviews', async ({ page }, testInfo) => {
  await page.goto('./')

  const cardIds = [
    'phrase.wo-probebuehne:en-de',
    'phrase.zurueckhalten:de-en',
    'phrase.ab-wo:en-de',
    'vocab.pfoertner:en-de',
    'vocab.wagner.maessig:en-de',
  ]
  await page.evaluate(async (ids) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('probe-learner')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const tx = db.transaction('reviews', 'readwrite')
    const at = Date.now()
    ids.forEach((id, index) => tx.objectStore('reviews').put({
      id, due: at - ids.length + index, reps: 0, lapses: 0, params: {}, updatedAt: at,
    }))
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  }, cardIds)
  await page.goto('./#/reviews')

  const main = page.getByRole('main')
  const prompt = main.locator('.flashcards-prompt')
  const answer = main.getByRole('textbox')
  await expect(prompt).toHaveText('Where can I find the rehearsal stage')
  await answer.fill('Wo finde ich die Probebühne?')
  await expect(prompt).toHaveText('Hier bitte etwas zurückhalten')
  const keys = main.getByRole('group', { name: 'Keyboard' })
  const phone = testInfo.project.name === 'phone'
  if (phone) {
    // Probe's keyboard replaces the phone's, in the answer's language: English here.
    await expect(answer).toHaveAttribute('inputmode', 'none')
    await expect(keys).toBeVisible()
    await expect(keys.getByRole('button', { name: 'w', exact: true })).toBeVisible()
    await expect(keys.getByRole('button', { name: 'Enter' })).toHaveCount(0)
    // It stays up when the field loses focus, and a key still types into the field.
    await answer.blur()
    await expect(keys).toBeVisible()
    await keys.getByRole('button', { name: 'h', exact: true }).tap()
    await expect(answer).toHaveValue('h')
    await expect(answer).toBeFocused()
    await answer.fill('')
    await expect(keys.getByRole('button', { name: /^ö/ })).toHaveCount(0)
  } else {
    await expect(keys).toBeHidden()
  }
  await page.keyboard.type('!')
  await expect(answer).toHaveValue('')
  await answer.fill('Hold back a little here please')
  await expect(prompt).toHaveText('From where, please')
  await answer.fill('Ab wo bitte')
  await expect(prompt).toHaveText('stage door keeper')
  if (phone) {
    await page.setViewportSize({ width: 320, height: 570 })
    const needed = /needed in the model answer/
    await expect(keys.getByRole('button', { name: 'ä', exact: true })).toBeVisible()
    await expect(keys.getByRole('button', { name: needed })).toHaveAccessibleName('ö (needed in the model answer)')
    await answer.fill('der Pfx')
    await answer.evaluate((el: HTMLInputElement) => el.setSelectionRange(6, 7))
    await keys.getByRole('button', { name: /^ö/ }).tap()
    await expect(answer).toHaveValue('der Pfö')
    await expect(answer).toBeFocused()
    await expect(keys.getByRole('button', { name: needed })).toHaveCount(0)
    await keys.getByRole('button', { name: 'Delete' }).tap()
    await expect(answer).toHaveValue('der Pf')
    await expect(keys.getByRole('button', { name: needed })).toHaveCount(1)
    await keys.getByRole('button', { name: /^ö/ }).tap()
    for (const letter of 'rtner') await keys.getByRole('button', { name: letter, exact: true }).tap()

    await expect(prompt).toHaveText('moderate')
    await expect(keys.getByRole('button', { name: needed })).toHaveCount(2)
    await page.getByRole('banner').getByLabel('More').click()
    await page.getByRole('banner').getByRole('link', { name: 'Settings' }).click()
    const toggle = page.getByRole('checkbox', { name: 'Highlight needed German letters' })
    await expect(toggle).toBeChecked()
    await toggle.uncheck()
    await page.goto('./#/reviews')
    await expect(prompt).toHaveText('moderate')
    await page.reload()
    await expect(prompt).toHaveText('moderate')
    await expect(page.locator('html')).toHaveAttribute('data-letter-hints', 'off')
    await expect(keys.getByRole('button', { name: needed })).toHaveCount(0)
    await answer.fill('mäxig')
    await answer.evaluate((el: HTMLInputElement) => el.setSelectionRange(2, 3))
    await keys.getByRole('button', { name: 'ß', exact: true }).tap()
  } else {
    await expect(keys).toBeHidden()
    await answer.fill('der Pfoertner')
    await expect(prompt).toHaveText('moderate')
    await answer.fill('maessig')
  }
  const reviewed = phone ? 1 : 5
  await expect(main.getByText(`You reviewed ${reviewed} ${reviewed === 1 ? 'card' : 'cards'}.`, { exact: true })).toBeVisible()
})
