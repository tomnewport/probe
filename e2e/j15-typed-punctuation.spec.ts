import { expect, test } from '@playwright/test'

test('J15 #172: accepts punctuation variants and offers umlaut keys in typed reviews', async ({ page }, testInfo) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'Got it', exact: true }).click()

  const cardIds = [
    'phrase.wo-probebuehne:en-de',
    'phrase.zurueckhalten:de-en',
    'phrase.ab-wo:en-de',
    'vocab.pfoertner:en-de',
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
  const keys = main.getByRole('group', { name: 'Umlauts' })
  await expect(keys).toHaveCount(0)
  await page.keyboard.type('!')
  await expect(answer).toHaveValue('')
  await answer.fill('Hold back a little here please')
  await expect(prompt).toHaveText('From where, please')
  await answer.fill('Ab wo bitte')
  await expect(prompt).toHaveText('stage door keeper')
  if (testInfo.project.name === 'phone') {
    await page.setViewportSize({ width: 320, height: 570 })
    await expect(keys.getByRole('button')).toHaveText(['ä', 'ö', 'ü'])
    await answer.fill('der Pfx')
    await answer.evaluate((el: HTMLInputElement) => el.setSelectionRange(6, 7))
    await keys.getByRole('button', { name: 'Insert ö' }).tap()
    await expect(answer).toHaveValue('der Pfö')
    await expect(answer).toBeFocused()
    await page.keyboard.type('rtner')
  } else {
    await expect(keys).toBeHidden()
    await answer.fill('der Pfoertner')
  }
  await expect(main.getByText('You reviewed 4 cards.', { exact: true })).toBeVisible()
})
