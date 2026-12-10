import { expect, test } from '@playwright/test'

test('J19: compound word parts appear only after scoring vocabulary reviews', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'Got it', exact: true }).click()
  const cardIds = ['vocab.probebuehne:de-en', 'vocab.probebuehne:en-de']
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
  const wordParts = main.locator('.word-part')
  const feedback = main.locator('.typed-answer-feedback')
  const answer = main.getByRole('textbox')
  const dontKnow = main.getByRole('button', { name: "I don't know" })
  const next = main.getByRole('button', { name: 'Continue', exact: true })

  await expect(prompt).toHaveText('die Probebühne')
  await expect(wordParts).toHaveCount(0)
  await answer.fill('the rehearsal stage')
  await expect(feedback).toHaveText('Correct')
  await expect(dontKnow).toBeHidden()
  await expect(prompt.locator('.word-part')).toHaveText(['Probe', 'bühne'])
  await wordParts.first().press('Enter')
  await expect(main.getByRole('tooltip')).toHaveText('rehearsal')
  await next.press('Enter')

  await expect(prompt).toHaveText('rehearsal stage')
  await expect(wordParts).toHaveCount(0)
  await expect(main.getByRole('tooltip')).toHaveCount(0)
  await answer.fill('die Bühne')
  await answer.press('Enter')
  await expect(feedback).toHaveText('Not quite. Answer: die Probebühne')
  await expect(feedback.locator('.word-part')).toHaveText(['Probe', 'bühne'])
  await expect(prompt).toHaveText('rehearsal stage')
  await wordParts.last().click()
  await expect(main.getByRole('tooltip')).toHaveText('stage')
  await next.click()

  await expect(answer).toBeEditable()
  await expect(wordParts).toHaveCount(0)
  await answer.fill('die Probebühne')
  await expect(feedback).toHaveText('Correct die Probebühne')
  await expect(feedback.locator('.word-part')).toHaveText(['Probe', 'bühne'])
  await next.click()
  await expect(main.getByText('You reviewed 2 cards.', { exact: true })).toBeVisible()
})
