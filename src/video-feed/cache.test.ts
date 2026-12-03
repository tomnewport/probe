import { afterEach, describe, expect, it, vi } from 'vitest'
import { availableVideo, FEED_VIDEO_CACHE, keepVideo } from './cache'

afterEach(() => vi.unstubAllGlobals())

function storage(cached = false) {
  const cache = { match: vi.fn(async () => cached ? new Response('saved') : undefined), put: vi.fn(async (_url: string, _response: Response) => {}) }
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

  it('reports download progress against Content-Length while saving the full response', async () => {
    const { cache } = storage()
    const chunks = [new Uint8Array(30), new Uint8Array(70)]
    const body = new ReadableStream<Uint8Array>({ start(c) { for (const chunk of chunks) c.enqueue(chunk); c.close() } })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 200, headers: { 'Content-Length': '100' } })))
    const onProgress = vi.fn()
    expect(await keepVideo('https://probe.test/clip.mp4', undefined, onProgress)).toBe(true)
    expect(onProgress.mock.calls.map(([f]) => f)).toEqual([0.3, 1])
    const stored = cache.put.mock.calls[0] as unknown as [string, Response]
    expect((await stored[1].arrayBuffer()).byteLength).toBe(100)
  })

  it('stops counting and reporting progress once the save fails', async () => {
    const { cache } = storage()
    cache.put.mockRejectedValue(new Error('quota'))
    let source!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({ start(c) { source = c } })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 200, headers: { 'Content-Length': '100' } })))
    const onProgress = vi.fn()
    await expect(keepVideo('https://probe.test/clip.mp4', undefined, onProgress)).rejects.toThrow('quota')
    // The failed save cancels the download, so late chunks may be refused outright.
    for (const chunk of [new Uint8Array(50), new Uint8Array(50)]) try { source.enqueue(chunk) } catch { /* download stopped */ }
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(onProgress).not.toHaveBeenCalled()
  })

  it('rejects without an unhandled rejection or late progress when the download is aborted mid-stream', async () => {
    const { cache } = storage()
    cache.put.mockImplementation(async (_url: string, response: Response) => { await response.arrayBuffer() })
    let source!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({ start(c) { source = c } })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 200, headers: { 'Content-Length': '100' } })))
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      const onProgress = vi.fn()
      const kept = keepVideo('https://probe.test/clip.mp4', undefined, onProgress)
      await vi.waitFor(() => expect(cache.put).toHaveBeenCalledOnce())
      source.enqueue(new Uint8Array(40))
      await vi.waitFor(() => expect(onProgress).toHaveBeenCalledWith(0.4))
      source.error(new DOMException('The operation was aborted.', 'AbortError'))
      await expect(kept).rejects.toThrow('aborted')
      await new Promise((resolve) => setTimeout(resolve, 10))
      expect(unhandled).not.toHaveBeenCalled()
      expect(onProgress).toHaveBeenCalledOnce()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })

  it('cancels an unread download body when the save fails', async () => {
    const { cache } = storage()
    cache.put.mockRejectedValue(new Error('quota'))
    const cancel = vi.fn()
    const body = new ReadableStream<Uint8Array>({ cancel })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 200, headers: { 'Content-Length': '100' } })))
    await expect(keepVideo('https://probe.test/clip.mp4', undefined, vi.fn())).rejects.toThrow('quota')
    await vi.waitFor(() => expect(cancel).toHaveBeenCalled())
  })

  it('does not fetch an existing download', async () => {
    storage(true)
    const fetchFn = vi.fn()
    vi.stubGlobal('fetch', fetchFn)
    expect(await keepVideo('https://probe.test/clip.mp4')).toBe(true)
    expect(fetchFn).not.toHaveBeenCalled()
  })
})
