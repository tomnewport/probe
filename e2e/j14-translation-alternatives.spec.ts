import { expect, test } from '@playwright/test'

test('J14 #170: accepts alternative translations in both directions in offline reviews', async ({ page, context }) => {
  await page.goto('./')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)

  const cardIds = ['phrase.einsatz-geben:de-en', 'phrase.auf-mich-schauen:en-de']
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

  await context.setOffline(true)
  try {
    await page.goto('./#/reviews')
    await page.reload()
    const main = page.getByRole('main')
    const prompt = main.locator('.flashcards-prompt')
    const next = main.getByRole('button', { name: 'Continue', exact: true })
    await expect(prompt).toHaveText('Ich gebe Ihnen den Einsatz')
    await main.getByRole('textbox', { name: 'Type the English' }).pressSequentially('I will give you the cue')
    await next.click()
    await expect(prompt).toHaveText('Please watch me')
    await main.getByRole('textbox', { name: /Type the German/ }).pressSequentially('Auf mich schauen, bitte')
    await next.click()
    await expect(main.getByText('2 cards reviewed', { exact: true })).toBeVisible()
  } finally {
    await context.setOffline(false)
  }
})
