import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { ContentBundle } from '../src/content/schema'

const bundle = JSON.parse(readFileSync(new URL('../content/bundle.json', import.meta.url), 'utf8')) as ContentBundle
const track = bundle.tracks.find((t) => t.id === 'ankommen')!
const lastLesson = track.lessonIds.at(-1)!
const nextTrack = bundle.tracks.find((t) => t.id === 'probe')!
const nextTitle = bundle.lessons.find((l) => l.id === nextTrack.lessonIds[0])!.title

test('J4 #59: finishes Ankommen, unlocks its picture, and keeps it in Progress offline', async ({ page, context }, testInfo) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('./')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await page.getByRole('button', { name: 'Got it', exact: true }).click()
  // The learner has finished every earlier lesson; the final listening lesson is played below.
  await page.evaluate(async ({ ids }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('probe-learner')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const tx = db.transaction(['progress', 'settings'], 'readwrite')
    const at = Date.now()
    for (const id of ids) tx.objectStore('progress').put({ id, status: 'completed', completedAt: at, updatedAt: at })
    tx.objectStore('settings').put({ id: 'sound', value: false, updatedAt: at })
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  }, { ids: track.lessonIds.slice(0, -1) })

  await page.goto(`./#/syllabus/${lastLesson}`)
  const main = page.getByRole('main')
  await expect(main.locator('.story')).toBeVisible()
  for (let question = 0; question < 6; question++) {
    const story = main.locator('.story')
    if (await story.getByRole('button', { name: "I don't know", exact: true }).isVisible()) {
      await story.getByRole('button', { name: "I don't know", exact: true }).click()
      await story.getByRole('button', { name: 'Continue', exact: true }).click()
    } else {
      await story.getByRole('textbox').fill('My answer to compare with the examples.')
      await story.getByRole('button', { name: 'Compare', exact: true }).click()
      await story.getByRole('button', { name: 'Understood', exact: true }).click()
    }
  }
  const unlock = main.getByRole('region', { name: 'Picture unlocked', exact: true })
  await expect(unlock).toBeVisible()
  await expect(unlock.getByRole('heading', { name: 'Ankommen', exact: true })).toBeVisible()
  const image = unlock.getByRole('img', { name: 'Karl, reward pose' })
  await expect.poll(() => image.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  // The next lesson's link: the goal's button (#175) on a lessons day, else the Next lesson section's.
  await expect(main.getByRole('link', { name: new RegExp(`^Start( lesson)?: ${nextTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) })).toBeVisible()
  await unlock.scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('module-unlocked.png') })

  await unlock.getByRole('link', { name: 'View your pictures' }).click()
  const collection = main.getByRole('region', { name: 'Module pictures', exact: true })
  await expect(collection.locator('[data-module="ankommen"]')).toHaveAttribute('data-unlocked', 'true')
  await expect(collection.locator('[data-unlocked="false"] img')).toHaveCount(0)
  await expect(collection.getByRole('img', { name: 'Karl, reward pose' })).toBeVisible()
  await collection.locator('[data-module="ankommen"]').scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('module-collection.png') })

  await context.setOffline(true)
  try {
    await page.reload()
    const cached = main.getByRole('region', { name: 'Module pictures', exact: true })
    const cachedImage = cached.getByRole('img', { name: 'Karl, reward pose' })
    await expect.poll(() => cachedImage.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    await expect(cached.locator('[data-module="ankommen"]')).toHaveAttribute('data-unlocked', 'true')
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Syllabus', exact: true }).click()
    await expect(main.getByText('8 of 8 lessons done', { exact: true })).toBeVisible()
  } finally {
    await context.setOffline(false)
  }
  expect(errors).toEqual([])
})
