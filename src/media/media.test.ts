import { describe, expect, it, vi } from 'vitest'
import { MEDIA_CACHE, type MediaManifest, type ReactionEntry, type SceneEntry } from './manifest'
import { createLessonMediaService, lessonMedia, mediaManifest, NETWORK_ONLY_QUERY, prefetchMedia, resolveMedia, sceneFor, type MediaEnv } from './media'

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
  it('returns the host’s reactions and one checkpoint scene per mood', () => {
    const media = lessonMedia(lesson, { manifest, cast: ['karl'], random: () => 0 })!
    expect(media.hostId).toBe('karl')
    expect(media.scenes).toEqual({ triumphant: 'stage-door', comedic: 'dressing-room' })
    expect(media.ids).toEqual([...intents.map((i) => `reaction-karl-${i}`), 'stage-door', 'dressing-room'])
  })

  it('prefers the track’s cast for the host and the scenes, and takes anyone when the track has none (#109)', () => {
    for (const r of [0, 0.3, 0.6, 0.99]) {
      const media = lessonMedia(lesson, { manifest, cast: ['mira', 'maestra-vera'], random: () => r })!
      expect(media.hostId).toBe('mira')
      expect(media.scenes).toEqual({ triumphant: 'stage-door', comedic: 'dressing-room' })
      // A cast with no triumphant scene of its own still gets one.
      expect(lessonMedia(lesson, { manifest, cast: ['toni'], random: () => r })!.scenes.triumphant).toMatch(/^(balcony|stage-door)$/)
    }
    const hosts = new Set([0, 0.5, 0.99].map((r) => lessonMedia(lesson, { manifest, random: () => r })!.hostId))
    expect(hosts).toEqual(new Set(['karl', 'mira', 'toni']))
    expect(lessonMedia(lesson, { manifest, cast: ['nobody'], random: () => 0 })).toMatchObject({ hostId: 'karl', scenes: { triumphant: 'balcony' } })
  })

  it('doesn’t repeat the previous host or the previous checkpoint’s scene when there is a choice (#109)', () => {
    for (const r of [0, 0.5, 0.99]) {
      const media = lessonMedia(lesson, { manifest, previous: { hostId: 'karl', sceneId: 'balcony' }, random: () => r })!
      expect(media.hostId).not.toBe('karl')
      expect(media.scenes.triumphant).toBe('stage-door')
    }
    // Only one cast host and one scene of the mood: they repeat.
    expect(lessonMedia(lesson, { manifest, cast: ['toni'], previous: { hostId: 'toni', sceneId: 'dressing-room' } })).toMatchObject({
      hostId: 'toni',
      scenes: { comedic: 'dressing-room' },
    })
  })

  it('avoids repeating the previous scene before preferring the cast, with several scenes of one mood (#109)', () => {
    const comedic = {
      fallbackScene: 'dinner',
      entries: [
        reaction('karl', 'approval'),
        scene('dinner', ['berger', 'karl'], 'comedic'),
        scene('performance', ['ben', 'klose'], 'comedic'),
        scene('meeting', ['nico', 'ines'], 'comedic'),
        scene('prompt-desk', ['alex', 'toni'], 'comedic'),
      ],
    }
    // The only cast scene plays first; then, with it as the previous scene, another scene of the mood plays.
    expect(lessonMedia(lesson, { manifest: comedic, cast: ['karl', 'mira'], random: () => 0 })!.scenes.comedic).toBe('dinner')
    for (const r of [0, 0.5, 0.99]) {
      const media = lessonMedia(lesson, { manifest: comedic, cast: ['karl', 'mira'], previous: { sceneId: 'dinner' }, random: () => r })!
      expect(media.scenes.comedic).toMatch(/^(performance|meeting|prompt-desk)$/)
    }
    // A fresh cast scene is still preferred over the other fresh scenes.
    const withTwoCast = { ...comedic, entries: [...comedic.entries, scene('rehearsal', ['mira', 'ben'], 'comedic')] }
    for (const r of [0, 0.5, 0.99]) {
      expect(lessonMedia(lesson, { manifest: withTwoCast, cast: ['karl', 'mira'], previous: { sceneId: 'dinner' }, random: () => r })!.scenes.comedic).toBe('rehearsal')
    }
  })

  it('leaves out a mood with no scenes, and sceneFor falls back to the other mood', () => {
    const triumphantOnly = { fallbackScene: 'balcony', entries: manifest.entries.filter((e) => e.family !== 'scene' || e.mood === 'triumphant') }
    const media = lessonMedia(lesson, { manifest: triumphantOnly, cast: ['karl'], random: () => 0 })!
    expect(media.scenes).toEqual({ triumphant: 'stage-door' })
    expect(sceneFor(media, 'comedic')).toBe('stage-door')
    expect(sceneFor({ scenes: { triumphant: 'a', comedic: 'b' } }, 'comedic')).toBe('b')
    expect(sceneFor({ scenes: {} }, 'comedic')).toBeUndefined()
  })

  it('is undefined when there are no reactions or no scenes', () => {
    expect(lessonMedia(lesson, { manifest: { fallbackScene: 'x', entries: manifest.entries.filter((e) => e.family === 'scene') } })).toBeUndefined()
    expect(lessonMedia(lesson, { manifest: { fallbackScene: 'x', entries: manifest.entries.filter((e) => e.family === 'reaction') } })).toBeUndefined()
  })

  it('works on the committed manifest: five reactions for any host, plus a scene of each mood', () => {
    const media = lessonMedia(lesson)!
    expect(media.ids).toHaveLength(mediaManifest.entries.filter((e) => e.family === 'reaction' && e.characterId === media.hostId).length + 2)
    for (const mood of ['triumphant', 'comedic'] as const) {
      expect(mediaManifest.entries.find((e) => e.id === media.scenes[mood])).toMatchObject({ family: 'scene', mood })
    }
  })

  it('the app’s service remembers the previous host and the scene the last checkpoint played', () => {
    const service = createLessonMediaService({ manifest }, { random: () => 0 })
    const first = service.pick(lesson)!
    expect(first.scenes.triumphant).toBe('balcony')
    service.played!('balcony')
    const second = service.pick(lesson)!
    expect(second.hostId).not.toBe(first.hostId)
    expect(second.scenes.triumphant).toBe('stage-door')
  })

  it('the app’s service takes the track’s cast per lesson', () => {
    const service = createLessonMediaService({ manifest }, { random: () => 0 })
    expect(service.pick(lesson, { cast: ['toni'] })).toMatchObject({ hostId: 'toni', scenes: { comedic: 'dressing-room' } })
    expect(service.pick(lesson, { cast: undefined })!.hostId).toBe('karl')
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
  const posterOf = (id: string) => `/probe/${manifest.entries.find((e) => e.id === id)!.poster}`
  const allUrls = ids.flatMap((id) => [urlOf(id), posterOf(id)])

  it('fetches every uncached asset and poster at low priority, at most two at once, and stores it', async () => {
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
    expect(fetch).toHaveBeenCalledTimes(allUrls.length - 1)
    expect(fetch.mock.calls.map((c) => c[0])).not.toContain(urlOf('reaction-karl-approval'))
    expect(fetch.mock.calls.map((c) => c[0])).toContain(posterOf('reaction-karl-approval'))
    expect(fetch.mock.calls.map((c) => c[0])).toContain(posterOf('stage-door'))
    for (const [, init] of fetch.mock.calls) expect(init?.priority).toBe('low')
    expect(put.mock.calls.map((c) => c[0]).sort()).toEqual(allUrls.filter((u) => u !== urlOf('reaction-karl-approval')).sort())
  })

  it('stores in the media cache, and leaves storing to the service worker when one is in control', async () => {
    const own = fakeCaches()
    await prefetchMedia(['stage-door'], { manifest, caches: own.caches, fetch: async () => new Response('v'), navigator: {} })
    expect(own.open).toHaveBeenCalledWith(MEDIA_CACHE)
    expect(own.put).toHaveBeenCalledTimes(2)

    const sw = fakeCaches()
    const fetch = vi.fn(async () => new Response('v'))
    await prefetchMedia(['stage-door'], { manifest, caches: sw.caches, fetch, navigator: { serviceWorker: { controller: {} } } })
    expect(fetch).toHaveBeenCalledTimes(2)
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
    expect(fetch).toHaveBeenCalledTimes(allUrls.length)
    // The approval sheet throws (its poster is fine); the teaching and signature sheets and posters fail.
    expect(put).toHaveBeenCalledTimes(allUrls.length - 5)
  })
})

describe('resolveMedia', () => {
  /** Fake `blob:` URLs, recording what was revoked. */
  const fakeObjectUrls = () => {
    let n = 0
    const revoked: string[] = []
    return { revoked, create: vi.fn((_blob: Blob) => `blob:test/${++n}`), revoke: vi.fn((url: string) => void revoked.push(url)) }
  }
  const env = (onLine: boolean, cached: string[] = [], objectUrls = fakeObjectUrls()): MediaEnv => ({
    base: '/',
    manifest,
    caches: fakeCaches(cached).caches,
    navigator: { onLine },
    objectUrls,
  })
  const teaching = ['/media/reaction-karl-teaching.0000abcd.webp', '/media/reaction-karl-teaching-poster.0000abcd.webp']

  it('returns a reaction’s URLs when online, cached or not', async () => {
    for (const cached of [[], teaching]) {
      const media = await resolveMedia('reaction-karl-teaching', env(true, cached))
      expect(media).toMatchObject({
        entry: manifest.entries.find((e) => e.id === 'reaction-karl-teaching'),
        src: '/media/reaction-karl-teaching.0000abcd.webp',
        poster: '/media/reaction-karl-teaching-poster.0000abcd.webp',
      })
      expect(() => media!.release()).not.toThrow()
    }
  })

  it('plays an uncached scene from the network past the service worker, so no load mixes network and cached ranges', async () => {
    const objectUrls = fakeObjectUrls()
    const media = await resolveMedia('stage-door', env(true, [], objectUrls))
    expect(media?.src).toBe(`/media/stage-door.0000abcd.mp4${NETWORK_ONLY_QUERY}`)
    expect(media?.poster).toBe('/media/stage-door-poster.0000abcd.webp')
    expect(objectUrls.create).not.toHaveBeenCalled()
  })

  it('plays a cached scene from a blob: URL (Safari needs ranges), online or offline, and release() revokes it once', async () => {
    for (const onLine of [true, false]) {
      const objectUrls = fakeObjectUrls()
      const media = (await resolveMedia('stage-door', env(onLine, ['/media/stage-door.0000abcd.mp4', '/media/stage-door-poster.0000abcd.webp'], objectUrls)))!
      expect(media.entry.id).toBe('stage-door')
      expect(media.src).toBe('blob:test/1')
      expect(objectUrls.create.mock.calls[0][0]).toBeInstanceOf(Blob)
      expect(media.poster).toBe('/media/stage-door-poster.0000abcd.webp')
      media.release()
      media.release()
      expect(objectUrls.revoked).toEqual(['blob:test/1'])
    }
  })

  it('offline, returns a cached reaction, without its poster if that isn’t cached', async () => {
    expect(await resolveMedia('reaction-karl-teaching', env(false, teaching))).toMatchObject({ entry: { id: 'reaction-karl-teaching' }, poster: teaching[1] })
    expect(await resolveMedia('reaction-karl-teaching', env(false, [teaching[0]]))).toMatchObject({ src: teaching[0], poster: null })
  })

  it('offline and uncached: nothing for a reaction, the precached fallback scene as a blob: URL for a scene', async () => {
    expect(await resolveMedia('reaction-karl-teaching', env(false))).toBeNull()
    const fallback = await resolveMedia('stage-door', env(false, ['/media/balcony.0000abcd.mp4', '/media/balcony-poster.0000abcd.webp']))
    expect(fallback).toMatchObject({ entry: { id: 'balcony' }, src: 'blob:test/1', poster: '/media/balcony-poster.0000abcd.webp' })
    expect(await resolveMedia('unknown', env(true))).toBeNull()
  })

  it('reads a real cached Response into a blob with the default object URLs', async () => {
    const caches = { match: async () => new Response(new Uint8Array([1, 2, 3])), open: async () => ({}) } as unknown as MediaEnv['caches']
    const media = (await resolveMedia('stage-door', { base: '/', manifest, caches, navigator: { onLine: false } }))!
    expect(media.src).toMatch(/^blob:/)
    media.release()
  })

  it('treats a failing or missing cache as uncached', async () => {
    const broken = { match: () => Promise.reject(new Error('denied')), open: () => Promise.reject(new Error('denied')) } as unknown as MediaEnv['caches']
    expect(await resolveMedia('reaction-karl-teaching', { manifest, caches: broken, navigator: { onLine: false } })).toBeNull()
    expect(await resolveMedia('stage-door', { manifest, caches: undefined, navigator: { onLine: false } })).toMatchObject({ entry: { id: 'balcony' }, poster: null })
  })
})
