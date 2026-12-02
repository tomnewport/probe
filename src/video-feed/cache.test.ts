import { afterEach, describe, expect, it, vi } from 'vitest'
import { availableVideo, FEED_VIDEO_CACHE, keepVideo } from './cache'

afterEach(() => vi.unstubAllGlobals())

function storage(cached = false) {
  const cache = { match: vi.fn(async () => cached ? new Response('saved') : undefined), put: vi.fn(async () => {}) }
  const open = vi.fn(async () => cache)
  vi.stubGlobal('caches', { open })
  return { cache, open }
}

describe('on-demand feed video cache', () => {
  it('resolves uncached videos online and only downloaded videos offline', async () => {
    vi.stubGlobal('navigator', { onLine: true })
    expect(await availableVideo('https://probe.test/clip.mp4')).toBe('https://probe.test/clip.mp4')
    vi.stubGlobal('navigator', { onLine: false })
    const { cache } = storage()
    expect(await availableVideo('https://probe.test/clip.mp4')).toBeNull()
    cache.match.mockResolvedValue(new Response('saved'))
    expect(await availableVideo('https://probe.test/clip.mp4')).toBe('https://probe.test/clip.mp4')
  })

  it('requests a full 200 response and never stores partial responses', async () => {
    const { cache, open } = storage()
    const fetchFn = vi.fn(async () => new Response('video', { status: 200 }))
    vi.stubGlobal('fetch', fetchFn)
    const signal = new AbortController().signal
    expect(await keepVideo('https://probe.test/clip.mp4', signal)).toBe(true)
    expect(open).toHaveBeenCalledWith(FEED_VIDEO_CACHE)
    expect(fetchFn).toHaveBeenCalledWith('https://probe.test/clip.mp4', { signal })
    expect(cache.put).toHaveBeenCalledOnce()
    fetchFn.mockResolvedValue(new Response('partial', { status: 206 }))
    expect(await keepVideo('https://probe.test/other.mp4')).toBe(false)
    expect(cache.put).toHaveBeenCalledOnce()
  })

  it('does not fetch an existing download', async () => {
    storage(true)
    const fetchFn = vi.fn()
    vi.stubGlobal('fetch', fetchFn)
    expect(await keepVideo('https://probe.test/clip.mp4')).toBe(true)
    expect(fetchFn).not.toHaveBeenCalled()
  })
})
