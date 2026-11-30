import type { AudioPack } from '../content/packs'

/** Cache Storage name for downloaded audio. The service worker serves audio from it (cache first). */
export const AUDIO_CACHE = 'probe-audio'

/** The subset of the Cache API used here, so tests can pass a fake. */
export interface PackCache {
  match(url: string): Promise<Response | undefined>
  put(url: string, response: Response): Promise<void>
}

export type Fetch = (url: string) => Promise<Response>

/** Human-readable size, e.g. `1.4 MB`. */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`
  const units = ['kB', 'MB', 'GB']
  let value = bytes
  let unit = ''
  for (const u of units) {
    value /= 1000
    unit = u
    if (value < 1000) break
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${unit}`
}

/** Resolves a manifest URL against the app base (e.g. `/probe/`). */
export const packFileUrl = (base: string, url: string) => `${base.replace(/\/?$/, '/')}${url}`

/** True when every file of the pack is in the cache. */
export async function isPackDownloaded(pack: AudioPack, cache: PackCache, base: string): Promise<boolean> {
  if (pack.files.length === 0) return false
  for (const f of pack.files) {
    if (!(await cache.match(packFileUrl(base, f.url)))) return false
  }
  return true
}

/**
 * Downloads every file of a pack that isn't cached yet. Throws on the first failed
 * request; files already stored stay cached, so a retry resumes where it stopped.
 */
export async function downloadPack(
  pack: AudioPack,
  cache: PackCache,
  fetchFn: Fetch,
  base: string,
  onProgress?: (doneBytes: number, totalBytes: number) => void,
): Promise<void> {
  let done = 0
  onProgress?.(done, pack.bytes)
  for (const f of pack.files) {
    const url = packFileUrl(base, f.url)
    if (!(await cache.match(url))) {
      const response = await fetchFn(url)
      if (!response.ok) throw new Error(`Download failed (${response.status}): ${f.url}`)
      await cache.put(url, response)
    }
    done += f.bytes
    onProgress?.(done, pack.bytes)
  }
}
