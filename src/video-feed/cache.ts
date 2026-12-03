export const FEED_VIDEO_CACHE = 'probe-feed-videos'

export async function availableVideo(url: string): Promise<string | null> {
  if (globalThis.navigator?.onLine !== false) return url
  if (!globalThis.caches) return null
  return (await (await caches.open(FEED_VIDEO_CACHE)).match(url)) ? url : null
}

/** Reports download progress as a fraction from 0 to 1. Only called when the size is known. */
export type VideoProgress = (fraction: number) => void

/** Fetch a full 200 response: video elements commonly request uncachable partial (206) data. */
export async function keepVideo(url: string, signal?: AbortSignal, onProgress?: VideoProgress): Promise<boolean> {
  if (!globalThis.caches) return false
  const cache = await caches.open(FEED_VIDEO_CACHE)
  if (await cache.match(url)) return true
  const response = await fetch(url, { signal })
  if (response.status !== 200) return false
  const total = Number(response.headers.get('Content-Length'))
  if (!onProgress || !(total > 0) || !response.body) {
    await cache.put(url, response)
    return true
  }
  // Count a copy of the body while the original streams into the cache.
  const counted = response.clone().body!.getReader()
  const count = async () => {
    let loaded = 0
    for (;;) {
      const { done, value } = await counted.read()
      if (done) return
      loaded += value.byteLength
      onProgress(Math.min(1, loaded / total))
    }
  }
  // A failed save stops the count, so no second download keeps running and no progress follows it.
  // Cancelling an already-errored stream (an aborted download) rejects, so those rejections are ignored.
  const save = cache.put(url, response).catch((error: unknown) => {
    counted.cancel().catch(() => {})
    if (response.body && !response.body.locked) response.body.cancel().catch(() => {})
    throw error
  })
  await Promise.all([save, count()])
  return true
}
