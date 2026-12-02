export const FEED_VIDEO_CACHE = 'probe-feed-videos'

export async function availableVideo(url: string): Promise<string | null> {
  if (globalThis.navigator?.onLine !== false) return url
  if (!globalThis.caches) return null
  return (await (await caches.open(FEED_VIDEO_CACHE)).match(url)) ? url : null
}

/** Fetch a full 200 response: video elements commonly request uncachable partial (206) data. */
export async function keepVideo(url: string, signal?: AbortSignal): Promise<boolean> {
  if (!globalThis.caches) return false
  const cache = await caches.open(FEED_VIDEO_CACHE)
  if (await cache.match(url)) return true
  const response = await fetch(url, { signal })
  if (response.status !== 200) return false
  await cache.put(url, response)
  return true
}
