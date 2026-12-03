import type { Lesson } from '../content/schema'
import manifestJson from './manifest.json'
import { MEDIA_CACHE, type MediaEntry, type MediaManifest, type ReactionEntry, type SceneEntry } from './manifest'

/**
 * Character reactions and reward scenes at run time (#116). The manifest is bundled, so it is
 * always there offline; the files themselves are fetched on demand into the `probe-media` cache
 * (only the fallback scene is precached). Nothing here waits on the network before an exercise
 * or the checkpoint can be shown.
 */
export const mediaManifest = manifestJson as MediaManifest

/** What the media functions read from the browser. Every field is optional, so tests can leave them out. */
export interface MediaEnv {
  /** App base URL, e.g. `/probe/`; the manifest's paths are relative to it. */
  base?: string
  manifest?: MediaManifest
  caches?: Pick<CacheStorage, 'open' | 'match'>
  navigator?: {
    onLine?: boolean
    connection?: { saveData?: boolean }
    serviceWorker?: { controller?: unknown }
  }
  fetch?: (url: string, init?: RequestInit & { priority?: 'high' | 'low' | 'auto' }) => Promise<Response>
  /** Makes and revokes `blob:` URLs (defaults to `URL.createObjectURL` / `URL.revokeObjectURL`). */
  objectUrls?: { create(blob: Blob): string; revoke(url: string): void }
}

const browserEnv = (): MediaEnv => ({
  base: import.meta.env?.BASE_URL ?? '/',
  caches: globalThis.caches,
  navigator: globalThis.navigator as MediaEnv['navigator'],
  fetch: globalThis.fetch?.bind(globalThis),
  objectUrls: { create: (blob) => URL.createObjectURL(blob), revoke: (url) => URL.revokeObjectURL(url) },
})

const withDefaults = (env: MediaEnv = {}) => ({ ...browserEnv(), manifest: mediaManifest, ...env })

/** An asset's URL against the app base. */
export const mediaUrl = (path: string, base = '/') => `${base}${path}`

/** What a lesson can need: its host character's reactions and the checkpoint scene. */
export interface LessonMedia {
  hostId: string
  sceneId: string
  /** Every asset to prefetch: the host's reactions, then the scene. */
  ids: string[]
}

export interface LessonMediaOptions {
  manifest?: MediaManifest
  /** The lesson's track cast (character ids). Preferred for the host and the scene; any character when empty. */
  cast?: readonly string[]
  /** The previous lesson's picks, not repeated when there is a choice. */
  previous?: Partial<Pick<LessonMedia, 'hostId' | 'sceneId'>>
  random?: () => number
}

const pick = <T>(items: readonly T[], avoid: (t: T) => boolean, random: () => number): T | undefined => {
  const fresh = items.filter((t) => !avoid(t))
  const from = fresh.length ? fresh : items
  return from[Math.min(from.length - 1, Math.floor(random() * from.length))]
}

/**
 * Picks a lesson's host character and checkpoint scene when the lesson starts, so the scene the
 * checkpoint plays is the one that was prefetched. The host comes from the track's cast if it has
 * reactions (otherwise any character with reactions); the scene preferably features a cast
 * member. Neither repeats the previous lesson's pick when there is a choice. Undefined if the
 * manifest has no reactions or no scenes.
 */
export function lessonMedia(_lesson: Pick<Lesson, 'id'>, opts: LessonMediaOptions = {}): LessonMedia | undefined {
  const manifest = opts.manifest ?? mediaManifest
  const random = opts.random ?? Math.random
  const cast = new Set(opts.cast ?? [])
  const reactions = manifest.entries.filter((e): e is ReactionEntry => e.family === 'reaction')
  const scenes = manifest.entries.filter((e): e is SceneEntry => e.family === 'scene')
  const hosts = [...new Set(reactions.map((r) => r.characterId))]
  const castHosts = hosts.filter((h) => cast.has(h))
  const hostId = pick(castHosts.length ? castHosts : hosts, (h) => h === opts.previous?.hostId, random)
  const castScenes = scenes.filter((s) => s.characterIds.some((c) => cast.has(c)))
  const scene = pick(castScenes.length ? castScenes : scenes, (s) => s.id === opts.previous?.sceneId, random)
  if (hostId === undefined || scene === undefined) return undefined
  return {
    hostId,
    sceneId: scene.id,
    ids: [...reactions.filter((r) => r.characterId === hostId).map((r) => r.id), scene.id],
  }
}

/**
 * Added to a scene video's URL when it is played from the network: the service worker's routes
 * don't match it (they match the bare content-hashed name), so the browser streams it directly.
 * See `resolveMedia`.
 */
export const NETWORK_ONLY_QUERY = '?stream'

/** At most this many prefetch requests run at once. */
export const PREFETCH_CONCURRENCY = 2

/**
 * Warms the media cache with `ids` (each asset and its poster) at low priority, two requests at a time. Call it once the
 * first exercise has rendered. Skipped when offline or when Save-Data is on; assets already
 * cached are not fetched again, and failures are silent. With a service worker in control the
 * request goes through its `probe-media` route, which stores it; without one, the response is
 * stored here.
 */
export async function prefetchMedia(ids: readonly string[], env?: MediaEnv): Promise<void> {
  const { base, manifest, caches, navigator, fetch } = withDefaults(env)
  if (!caches || !fetch || navigator?.onLine === false || navigator?.connection?.saveData) return
  const byId = new Map(manifest.entries.map((e) => [e.id, e]))
  const urls = [...new Set(ids.flatMap((id) => {
    const e = byId.get(id)
    return e ? [mediaUrl(e.src, base), mediaUrl(e.poster, base)] : []
  }))]
  const controlled = Boolean(navigator?.serviceWorker?.controller)
  const warm = async (url: string) => {
    try {
      if (await caches.match(url)) return
      const response = await fetch(url, { priority: 'low', credentials: 'same-origin' })
      if (response.status !== 200) return
      if (controlled) await response.arrayBuffer()
      else await (await caches.open(MEDIA_CACHE)).put(url, response)
    } catch {
      // Silent: a missing reaction or scene is never an error the learner sees.
    }
  }
  const queue = [...urls]
  const worker = async () => {
    for (let url = queue.shift(); url !== undefined; url = queue.shift()) await warm(url)
  }
  await Promise.all(Array.from({ length: Math.min(PREFETCH_CONCURRENCY, queue.length) }, worker))
}

/** A playable asset: its manifest entry and the URLs to give the element. */
export interface ResolvedMedia {
  entry: MediaEntry
  /** For a scene, a `blob:` URL when the video is cached (see `resolveMedia`); otherwise a URL against the app base. */
  src: string
  /** The poster's URL, or null when offline and it isn't cached (then show frame 0 of the sprite sheet, or nothing). */
  poster: string | null
  /** Frees the `blob:` URL, if any. Call it when the element is done with `src`; safe to call more than once. */
  release(): void
}

/**
 * The asset to show for `id`, from the cache or the network: the asset if it is cached or the
 * device is online. Otherwise null for a reaction, and the precached fallback scene for a scene.
 * Only the cache is consulted, never the network, so callers don't wait on it.
 *
 * A scene's video never goes through the service worker's range handling, so it plays on Safari
 * (which only plays video answered with `206` ranges) and never mixes network and cache-built
 * ranges in one load (which Chromium rejects, see #142):
 * - cached (in `probe-media`, or the precached fallback scene, whose precache route has no range
 *   support): `src` is a `blob:` URL of the cached copy, which every browser can seek in. Call
 *   `release()` when done with it.
 * - not cached (online): `src` is the network URL plus `NETWORK_ONLY_QUERY`, which no service
 *   worker route matches, so a prefetch that finishes mid-play can't switch the load to the cache.
 */
export async function resolveMedia(id: string, env?: MediaEnv): Promise<ResolvedMedia | null> {
  const { base, manifest, caches, navigator, objectUrls } = withDefaults(env)
  const entry = manifest.entries.find((e) => e.id === id)
  if (!entry) return null
  const match = async (url: string) => {
    try {
      return (await caches?.match(url)) ?? undefined
    } catch {
      return undefined
    }
  }
  const online = navigator?.onLine !== false
  const resolved = async (e: MediaEntry, cachedSrc?: Response): Promise<ResolvedMedia> => {
    const src = mediaUrl(e.src, base)
    const poster = mediaUrl(e.poster, base)
    const posterUrl = online || (await match(poster)) ? poster : null
    const plain = { entry: e, poster: posterUrl, release: () => undefined }
    if (e.family !== 'scene') return { ...plain, src }
    const cachedVideo = cachedSrc ?? (await match(src))
    if (cachedVideo && objectUrls) {
      try {
        let blobUrl: string | undefined = objectUrls.create(await cachedVideo.blob())
        return {
          ...plain,
          src: blobUrl,
          release: () => {
            if (blobUrl) objectUrls.revoke(blobUrl)
            blobUrl = undefined
          },
        }
      } catch {
        // An unreadable cached copy: use the network URL instead.
      }
    }
    return { ...plain, src: `${src}${NETWORK_ONLY_QUERY}` }
  }
  const cachedSrc = await match(mediaUrl(entry.src, base))
  if (online || cachedSrc) return resolved(entry, cachedSrc)
  if (entry.family === 'reaction') return null
  const fallback = manifest.entries.find((e) => e.id === manifest.fallbackScene)
  return fallback ? resolved(fallback) : null
}

/** How the lesson player gets its media: pick at lesson start, prefetch once the first exercise shows. */
export interface LessonMediaService {
  pick(lesson: Pick<Lesson, 'id'>): LessonMedia | undefined
  prefetch(ids: readonly string[]): unknown
}

/** The app's lesson media: `lessonMedia` (remembering the previous lesson's picks) and `prefetchMedia`. */
export function createLessonMediaService(env?: MediaEnv, opts: Omit<LessonMediaOptions, 'previous'> = {}): LessonMediaService {
  let previous: LessonMedia | undefined
  return {
    pick(lesson) {
      const media = lessonMedia(lesson, { manifest: env?.manifest, ...opts, previous })
      if (media) previous = media
      return media
    },
    prefetch: (ids) => prefetchMedia(ids, env),
  }
}
