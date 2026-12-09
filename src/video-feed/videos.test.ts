// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { feed, memoryRepo, post } from './fixtures.test-support'
import { likePost } from './state'
import { mountVideos, videosHash, type Videos } from './videos'

const mounted: Videos[] = []
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
})
afterEach(async () => {
  for (const videos of mounted) await videos.onScreen('today')
  mounted.length = 0
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
const settle = () => vi.advanceTimersByTimeAsync(25)
const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ').trim() ?? ''

async function setup(storage = memoryRepo()) {
  const root = document.createElement('div')
  document.body.replaceChildren(root)
  const videos = mountVideos({
    root, repo: Promise.resolve(storage.repo), base: '/probe/', loadFeed: async () => feed,
    playerOptions: { resolveUrl: async (url) => url, cacheVideo: async () => true },
  })
  mounted.push(videos)
  await videos.onScreen('videos')
  await settle()
  const button = (label: string) => [...root.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label || b.textContent === label)
  return { root, videos, button, ...storage }
}

describe('Liked videos (#/videos, #161)', () => {
  it('lives at #/videos', () => {
    expect(videosHash).toBe('#/videos')
  })

  it('lists the liked posts, and replays one without questions, scores or Finish round', async () => {
    const storage = memoryRepo()
    await likePost(storage.repo, post.id, 1)
    const v = await setup(storage)
    expect(text(v.root.querySelector('[role="status"]')!)).toBe('1 liked video. Rewatch any time.')
    const cards = v.root.querySelectorAll('article')
    expect([...cards].map((c) => c.getAttribute('aria-label'))).toEqual(['Post by @nico'])
    expect(v.root.querySelector('[role="feed"]')!.getAttribute('aria-label')).toBe('Liked videos')
    v.button('Watch post by @nico')!.click()
    await settle()
    const video = v.root.querySelector('video')!
    expect(video.getAttribute('src')).toContain(`/probe/${post.src}`)
    video.dispatchEvent(new Event('ended'))
    await settle()
    expect(v.root.querySelector('.video-choices')).toBeNull()
    expect(v.attempts).toHaveLength(0)
    expect(text(v.root)).not.toMatch(/Score|Finish round/)
  })

  it('says how to like a video when there are none yet', async () => {
    const v = await setup()
    expect(v.root.querySelector('article')).toBeNull()
    expect(text(v.root.querySelector('[role="status"]')!)).toBe('No liked videos yet. Get both questions right on Today’s video to like it.')
  })

  it('stops the video when the learner leaves, and plays one post at a time', async () => {
    const storage = memoryRepo()
    for (const p of feed.posts) await likePost(storage.repo, p.id, 1)
    const v = await setup(storage)
    v.button('Watch post by @nico')!.click()
    await settle()
    const first = v.root.querySelector('video')!
    v.button('Watch post by @mira')!.click()
    await settle()
    expect(first.hasAttribute('src')).toBe(false)
    expect(v.root.querySelectorAll('video[src]')).toHaveLength(1)
    expect(v.button('Watch post by @nico')).toBeDefined()
    await v.videos.onScreen('today')
    expect(v.root.querySelectorAll('video[src]')).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops a video scrolled out of view', async () => {
    let visibility!: (entries: Partial<IntersectionObserverEntry>[]) => void
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: IntersectionObserverCallback) {
        visibility = (entries) => callback(entries as IntersectionObserverEntry[], this as unknown as IntersectionObserver)
      }
      observe() {}
      disconnect() {}
    })
    const storage = memoryRepo()
    await likePost(storage.repo, post.id, 1)
    const v = await setup(storage)
    v.button('Watch post by @nico')!.click()
    await settle()
    visibility([{ target: v.root.querySelector('[data-post-id="feed-pilot-01"]')!, isIntersecting: false }])
    expect(v.root.querySelector('video')).toBeNull()
    expect(v.button('Watch post by @nico')).toBeDefined()
  })

  it('offers a retry when a liked video can’t load', async () => {
    const storage = memoryRepo()
    await likePost(storage.repo, post.id, 1)
    const root = document.createElement('div')
    document.body.replaceChildren(root)
    const resolveUrl = vi.fn(async (_url: string): Promise<string | null> => null)
    const videos = mountVideos({ root, repo: Promise.resolve(storage.repo), base: '/', loadFeed: async () => feed, playerOptions: { resolveUrl, cacheVideo: async () => true } })
    mounted.push(videos)
    await videos.onScreen('videos')
    await settle()
    root.querySelector<HTMLButtonElement>('.video-watch')!.click()
    await settle()
    expect(text(root)).toContain('unavailable right now')
    resolveUrl.mockImplementation(async (url) => url)
    ;[...root.querySelectorAll('button')].find((b) => b.textContent === 'Retry video')!.click()
    await settle()
    expect(root.querySelector('video[src]')).not.toBeNull()
  })

  it('says so when the videos can’t load', async () => {
    const root = document.createElement('div')
    document.body.replaceChildren(root)
    const videos = mountVideos({ root, repo: Promise.resolve(memoryRepo().repo), base: '/', loadFeed: async () => { throw new Error('offline') } })
    mounted.push(videos)
    await videos.onScreen('videos')
    expect(text(root)).toContain('Your liked videos couldn’t load.')
  })
})
