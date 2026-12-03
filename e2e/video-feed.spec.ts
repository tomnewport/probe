import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

const authored = JSON.parse(readFileSync(new URL('../docs/feed/posts-001-020.json', import.meta.url), 'utf8'))
const pilot = authored.posts.find((p: { id: string }) => p.id === 'feed-pilot-01')

test('watch → two answers → like → liked collection, including offline replay and navigation cleanup', async ({ page, context }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('./#/speed')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await page.getByRole('link', { name: 'Play: Video feed', exact: true }).click()
  const first = page.getByRole('article', { name: 'Post by @nico', exact: true }).first()
  await first.getByRole('button', { name: 'Watch post by @nico', exact: true }).click()
  const video = first.locator('video')
  await expect(video).toHaveAttribute('src', /feed-videos\/feed-pilot-01-[a-f0-9]+\.mp4$/)
  const size = await video.boundingBox()
  expect(size).not.toBeNull()
  expect(Math.abs(size!.width - size!.height)).toBeLessThan(2)
  // Play the actual shipped MP4 to exercise media events and the assigned-voice asset.
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await expect(first.getByRole('group', { name: pilot.questions[0].prompt })).toBeVisible({ timeout: 20_000 })
  await expect(first.getByRole('group', { name: pilot.questions[1].prompt })).toHaveCount(0)
  for (const question of pilot.questions) {
    const choices = first.getByRole('group', { name: question.prompt })
    const answer = choices.getByRole('button', { name: question.choices[question.answerIndex], exact: true })
    // Choices take answers once the answer window opens, on the frame after they are shown.
    await expect(answer).toBeEnabled()
    await answer.focus()
    await answer.press('Enter')
  }
  await expect(first.getByText('Liked! Find this post in your liked collection.')).toBeVisible()
  await expect(page.getByText('Score: 20', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Liked (1)', exact: true }).click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await page.getByRole('button', { name: 'Watch post by @nico', exact: true }).click()
  // The player saves the video before giving the element its source; play once it has one.
  await expect(page.locator('.video-post-video')).toHaveAttribute('src', /feed-videos\/feed-pilot-01-[a-f0-9]+\.mp4$/)
  await page.locator('.video-post-video').evaluate((v: HTMLVideoElement) => v.play())
  await expect(page.getByText('Available offline', { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Liked (1)', exact: true })).toBeVisible()
  await expect(page.locator('[data-post-id="feed-pilot-01"]')).toHaveCount(0)
  await context.setOffline(true)
  try {
    await page.reload()
    await page.getByRole('button', { name: 'Liked (1)', exact: true }).click()
    await page.getByRole('button', { name: 'Watch post by @nico', exact: true }).click()
    const saved = page.locator('.video-post-video')
    await expect(saved).toHaveAttribute('src', /feed-videos\/feed-pilot-01-[a-f0-9]+\.mp4$/)
    await saved.evaluate((v: HTMLVideoElement) => v.play())
    await expect.poll(() => saved.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0)
    await expect(page.locator('.video-choices')).toHaveCount(0)
    await page.getByRole('link', { name: 'All games', exact: true }).click()
    await expect(page.locator('video[src]')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Play: Video feed', exact: true })).toBeVisible()
  } finally { await context.setOffline(false) }
  expect(errors).toEqual([])
})
