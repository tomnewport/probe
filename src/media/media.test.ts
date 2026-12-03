import { describe, expect, it, vi } from 'vitest'
import { MEDIA_CACHE, type MediaManifest, type ReactionEntry, type SceneEntry } from './manifest'
import { createLessonMediaService, lessonMedia, mediaManifest, prefetchMedia, resolveMedia, type MediaEnv } from './media'

const reaction = (characterId: string, intent: ReactionEntry['intent']): ReactionEntry => ({
  id: `reaction-${characterId}-${intent}`,
  family: 'reaction',
  characterId,
  intent,
  loop: intent === 'teaching' || intent === 'time_ticking',
  frameCount: 12,
  fps: 12,
  sprite: { columns: 4, rows: 3, frameSize: 192 },
  src: `media/reaction-${characterId}-${intent}.0000abcd.webp`,
  poster: `media/reaction-${characterId}-${intent}-poster.0000abcd.webp`,
  alt: characterId,
})
const scene = (id: string, characterIds: string[], mood: SceneEntry['mood'] = 'triumphant'): SceneEntry => ({
  id,
  family: 'scene',
  characterIds,
  mood,
  loop: false,
  frameCount: 72,
  fps: 24,
  width: 960,
  height: 540,
  src: `media/${id}.0000abcd.mp4`,
  poster: `media/${id}-poster.0000abcd.webp`,
  alt: id,
})
const intents = ['approval', 'disapproval', 'time_ticking', 'teaching', 'signature'] as const
const manifest: MediaManifest = {
  fallbackScene: 'balcony',
  entries: [
    ...intents.map((i) => reaction('karl', i)),
    ...intents.map((i) => reaction('mira', i)),
    reaction('toni', 'approval'),
    scene('balcony', ['frau-klose', 'herr-berger']),
    scene('stage-door', ['karl', 'maestra-vera']),
    scene('dressing-room', ['toni', 'mira'], 'comedic'),
  ],
}
const lesson = { id: 'ankommen.pfoertner.vocab' }

describe('lessonMedia', () => {
  it('returns the host’s reactions and one checkpoint scene', () => {
    const media = lessonMedia(lesson, { manifest, cast: ['karl'], random: () => 0 })!
    expect(media.hostId).toBe('karl')
    expect(media.sceneId).toBe('stage-door')
    expect(media.ids).toEqual([...intents.map((i) => `reaction-karl-${i}`), 'stage-door'])
  })

  it('prefers the track’s cast for the host and the scene, and takes anyone when the track has none', () => {
    for (const r of [0, 0.3, 0.6, 0.99]) {
      const media = lessonMedia(lesson, { manifest, cast: ['mira', 'maestra-vera'], random: () => r })!
      expect(media.hostId).toBe('mira')
      expect(['stage-door', 'dressing-room']).toContain(media.sceneId)
    }
    const hosts = new Set([0, 0.5, 0.99].map((r) => lessonMedia(lesson, { manifest, random: () => r })!.hostId))
    expect(hosts).toEqual(new Set(['karl', 'mira', 'toni']))
    expect(lessonMedia(lesson, { manifest, cast: ['nobody'], random: () => 0 })).toMatchObject({ hostId: 'karl', sceneId: 'balcony' })
  })

  it('doesn’t repeat the previous host or scene when there is a choice', () => {
    for (const r of [0, 0.5, 0.99]) {
      const media = lessonMedia(lesson, { manifest, previous: { hostId: 'karl', sceneId: 'balcony' }, random: () => r })!
      expect(media.hostId).not.toBe('karl')
      expect(media.sceneId).not.toBe('balcony')
    }
    // Only one cast host and one cast scene: they repeat.
    expect(lessonMedia(lesson, { manifest, cast: ['toni'], previous: { hostId: 'toni', sceneId: 'dressing-room' } })).toMatchObject({
      hostId: 'toni',
      sceneId: 'dressing-room',
    })
  })

  it('is undefined when there are no reactions or no scenes', () => {
    expect(lessonMedia(lesson, { manifest: { fallbackScene: 'x', entries: manifest.entries.filter((e) => e.family === 'scene') } })).toBeUndefined()
    expect(lessonMedia(lesson, { manifest: { fallbackScene: 'x', entries: manifest.entries.filter((e) => e.family === 'reaction') } })).toBeUndefined()
  })

  it('works on the committed manifest: five reactions for any host, plus a scene', () => {
    const media = lessonMedia(lesson)!
    expect(media.ids).toHaveLength(mediaManifest.entries.filter((e) => e.family === 'reaction' && e.characterId === media.hostId).length + 1)
    expect(mediaManifest.entries.find((e) => e.id === media.sceneId)?.family).toBe('scene')
  })

  it('the app’s service remembers the previous lesson’s picks', () => {
    const service = createLessonMediaService({ manifest }, { random: () => 0 })
    const first = service.pick(lesson)!
    const second = service.pick(lesson)!
    expect(second.hostId).not.toBe(first.hostId)
    expect(second.sceneId).not.toBe(first.sceneId)
  })
})

/** A fake Cache Storage holding `cached` URLs, recording puts. */
function fakeCaches(cached: string[] = []) {
  const stored = new Set(cached)
  const put = vi.fn(async (url: string) => void stored.add(url))
  const open = vi.fn(async () => ({ put }) as unknown as Cache)
  const match = vi.fn(async (url: string) => (stored.has(url) ? new Response('x') : undefined))
  return { caches: { open, match } as unknown as MediaEnv['caches'], put, open, stored }
}

describe('prefetchMedia', () => {
  const ids = [...intents.map((i) => `reaction-karl-${i}`), 'stage-door']
  const urlOf = (id: string) => `/probe/${manifest.entries.find((e) => e.id === id)!.src}`

  it('fetches every uncached asset at low priority, at most two at once, and stores it', async () => {
    const { caches, put } = fakeCaches([urlOf('reaction-karl-approval')])
    let inFlight = 0
    let peak = 0
    const fetch = vi.fn(async (_url: string, _init?: RequestInit & { priority?: string }) => {
      peak = Math.max(peak, ++inFlight)
      await new Promise((r) => setTimeout(r, 1))
      inFlight--
      return new Response('data', { status: 200 })
    })
    await prefetchMedia(ids, { base: '/probe/', manifest, caches, fetch, navigator: { onLine: true } })
    expect(peak).toBe(2)
    expect(fetch).toHaveBeenCalledTimes(ids.length - 1)
    expect(fetch.mock.calls.map((c) => c[0])).not.toContain(urlOf('reaction-karl-approval'))
    for (const [, init] of fetch.mock.calls) expect(init?.priority).toBe('low')
    expect(put.mock.calls.map((c) => c[0]).sort()).toEqual(ids.slice(1).map(urlOf).sort())
  })

  it('stores in the media cache, and leaves storing to the service worker when one is in control', async () => {
    const own = fakeCaches()
    await prefetchMedia(['stage-door'], { manifest, caches: own.caches, fetch: async () => new Response('v'), navigator: {} })
    expect(own.open).toHaveBeenCalledWith(MEDIA_CACHE)
    expect(own.put).toHaveBeenCalledOnce()

    const sw = fakeCaches()
    const fetch = vi.fn(async () => new Response('v'))
    await prefetchMedia(['stage-door'], { manifest, caches: sw.caches, fetch, navigator: { serviceWorker: { controller: {} } } })
    expect(fetch).toHaveBeenCalledOnce()
    expect(sw.put).not.toHaveBeenCalled()
  })

  it('does nothing offline or with Save-Data on', async () => {
    const fetch = vi.fn(async () => new Response('v'))
    await prefetchMedia(ids, { manifest, caches: fakeCaches().caches, fetch, navigator: { onLine: false } })
    await prefetchMedia(ids, { manifest, caches: fakeCaches().caches, fetch, navigator: { onLine: true, connection: { saveData: true } } })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('fails silently, carries on after a failure, and never stores an error or partial response', async () => {
    const { caches, put } = fakeCaches()
    const fetch = vi.fn(async (url: string) => {
      if (url.includes('-approval.')) throw new TypeError('network')
      if (url.includes('teaching')) return new Response('', { status: 404 })
      if (url.includes('signature')) return new Response('', { status: 206 })
      return new Response('v')
    })
    await expect(prefetchMedia([...ids, 'unknown-id'], { manifest, caches, fetch, navigator: {} })).resolves.toBeUndefined()
    expect(fetch).toHaveBeenCalledTimes(ids.length)
    expect(put).toHaveBeenCalledTimes(ids.length - 3)
  })
})

describe('resolveMedia', () => {
  const env = (onLine: boolean, cached: string[] = []): MediaEnv => ({ base: '/', manifest, caches: fakeCaches(cached).caches, navigator: { onLine } })

  it('returns the URLs when online, cached or not', async () => {
    expect(await resolveMedia('reaction-karl-teaching', env(true))).toEqual({
      entry: manifest.entries.find((e) => e.id === 'reaction-karl-teaching'),
      src: '/media/reaction-karl-teaching.0000abcd.webp',
      poster: '/media/reaction-karl-teaching-poster.0000abcd.webp',
    })
    expect((await resolveMedia('stage-door', env(true)))?.src).toBe('/media/stage-door.0000abcd.mp4')
  })

  it('offline, returns a cached asset', async () => {
    expect((await resolveMedia('reaction-karl-teaching', env(false, ['/media/reaction-karl-teaching.0000abcd.webp'])))?.entry.id).toBe('reaction-karl-teaching')
    expect((await resolveMedia('stage-door', env(false, ['/media/stage-door.0000abcd.mp4'])))?.entry.id).toBe('stage-door')
  })

  it('offline and uncached: nothing for a reaction, the fallback scene for a scene', async () => {
    expect(await resolveMedia('reaction-karl-teaching', env(false))).toBeNull()
    expect(await resolveMedia('stage-door', env(false))).toMatchObject({ entry: { id: 'balcony' }, src: '/media/balcony.0000abcd.mp4' })
    expect(await resolveMedia('unknown', env(true))).toBeNull()
  })

  it('treats a failing or missing cache as uncached', async () => {
    const broken = { match: () => Promise.reject(new Error('denied')), open: () => Promise.reject(new Error('denied')) } as unknown as MediaEnv['caches']
    expect(await resolveMedia('reaction-karl-teaching', { manifest, caches: broken, navigator: { onLine: false } })).toBeNull()
    expect((await resolveMedia('stage-door', { manifest, caches: undefined, navigator: { onLine: false } }))?.entry.id).toBe('balcony')
  })
})
