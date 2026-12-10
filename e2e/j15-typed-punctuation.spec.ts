import { expect, test } from '@playwright/test'

test('J15 #172: accepts punctuation variants and offers touch keys in typed reviews', async ({ page }, testInfo) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'Got it', exact: true }).click()

  const cardIds = [
    'phrase.wo-probebuehne:en-de',
    'phrase.zurueckhalten:de-en',
    'phrase.ab-wo:en-de',
    'phrase.einsatz-geben:de-en',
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
  await page.keyboard.type('!')
  await expect(answer).toHaveValue('')
  await answer.fill('Hold back a little here please')
  await expect(prompt).toHaveText('From where, please')
  await answer.fill('Ab wo bitte')
  await expect(prompt).toHaveText('Ich gebe Ihnen den Einsatz')

  const keys = main.getByRole('group', { name: 'Punctuation' })
  if (testInfo.project.name === 'phone') {
    await page.setViewportSize({ width: 320, height: 570 })
    await expect(keys).toBeVisible()
    await answer.fill('Ixll')
    await answer.evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 2))
    await keys.getByRole('button', { name: 'Insert apostrophe' }).tap()
    await expect(answer).toHaveValue("I'll")
    await expect(answer).toBeFocused()
    // Real keystrokes continue from the caret after the inserted character.
    await page.keyboard.press('End')
    await page.keyboard.type(' give you the cue')
  } else {
    await expect(keys).toBeHidden()
    await answer.fill("I'll give you the cue")
  }
  await expect(main.getByText('You reviewed 4 cards.', { exact: true })).toBeVisible()
})
