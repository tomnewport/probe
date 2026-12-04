import { describe, expect, it } from 'vitest'
import { dateSeed } from '../minigames/random'
import { DAILY_VIDEO_KEY, dailyRandom, pickDailyPost, readDailyVideo, writeDailyVideo } from './daily'
import { memoryRepo, post } from './fixtures.test-support'
import type { PostState } from './state'

const NOW = new Date(2026, 11, 4, 12).getTime()
const posts = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ ...post, id: `feed-${id}` }))


describe('the day’s video (#161)', () => {
  it('is the same for the same date seed, so it holds all day and after a reload', () => {
    const states = new Map<string, PostState>()
    const pick = (at: number) => pickDailyPost(posts, states, at, dailyRandom(at))!.id
    expect(pick(NOW)).toBe(pick(NOW + 3 * 3600_000))
    expect(pick(NOW)).toBe(pick(new Date(2026, 11, 4, 0, 0, 1).getTime()))
    // Over a month of days, more than one post comes up.
    const month = new Set(Array.from({ length: 30 }, (_, i) => pick(NOW + i * 24 * 3600_000)))
    expect(month.size).toBeGreaterThan(1)
  })

  it('skips liked posts and posts cooling down', () => {
    const states = new Map<string, PostState>([
      ['feed-a', { availableAt: 0, likedAt: NOW - 1000 }],
      ['feed-b', { availableAt: NOW + 60_000 }],
      ['feed-c', { availableAt: NOW - 1 }],
    ])
    const seen = new Set<string>()
    for (let i = 0; i < 50; i++) seen.add(pickDailyPost(posts, states, NOW, () => i / 50)!.id)
    expect([...seen].sort()).toEqual(['feed-c', 'feed-d', 'feed-e'])
    // A post whose cooldown has ended can be picked again.
    expect(pickDailyPost(posts, states, NOW + 60_000, () => 0)!.id).toBe('feed-b')
  })

  it('is none when every post is liked or cooling down: all caught up', () => {
    const states = new Map<string, PostState>(posts.map((p, i) => [p.id, i % 2 ? { availableAt: NOW + 1 } : { availableAt: 0, likedAt: 1 }]))
    expect(pickDailyPost(posts, states, NOW, () => 0)).toBeNull()
    expect(pickDailyPost([], new Map(), NOW, () => 0)).toBeNull()
  })

  it('is kept for its day only, with its outcome', async () => {
    const { repo, settings } = memoryRepo()
    const day = dateSeed(NOW)
    expect(await readDailyVideo(repo, day)).toBeUndefined()
    await writeDailyVideo(repo, { day, postId: 'feed-c', outcome: 'missed' })
    expect(await readDailyVideo(repo, day)).toEqual({ day, postId: 'feed-c', outcome: 'missed' })
    expect(await readDailyVideo(repo, dateSeed(NOW + 24 * 3600_000))).toBeUndefined()
    settings.set(DAILY_VIDEO_KEY, 'not json')
    expect(await readDailyVideo(repo, day)).toBeUndefined()
  })
})
