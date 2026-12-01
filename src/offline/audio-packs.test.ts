import { describe, expect, it, vi } from 'vitest'
import type { AudioPack } from '../content/packs'
import { downloadPack, formatBytes, isPackDownloaded, packFileUrl, type PackCache } from './audio-packs'

const pack: AudioPack = {
  id: 't',
  title: 'Track',
  bytes: 300,
  files: [
    { url: 'content/audio/a.mp3', bytes: 100, source: 'tts' },
    { url: 'content/audio/b.mp3', bytes: 200, source: 'tts' },
  ],
}

function fakeCache(initial: string[] = []): PackCache & { urls: Set<string> } {
  const urls = new Set(initial)
  return {
    urls,
    match: async (url) => (urls.has(url) ? new Response('x') : undefined),
    put: async (url) => void urls.add(url),
  }
}

describe('formatBytes', () => {
  it('formats sizes for display', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(999)).toBe('999 B')
    expect(formatBytes(1500)).toBe('1.5 kB')
    expect(formatBytes(250_000)).toBe('250 kB')
    expect(formatBytes(1_400_000)).toBe('1.4 MB')
    expect(formatBytes(2_000_000_000)).toBe('2.0 GB')
  })
})

describe('packFileUrl', () => {
  it('resolves against the app base', () => {
    expect(packFileUrl('/probe/', 'content/a.mp3')).toBe('/probe/content/a.mp3')
    expect(packFileUrl('/', 'content/a.mp3')).toBe('/content/a.mp3')
  })
})

describe('downloadPack', () => {
  it('fetches and caches every file, reporting progress', async () => {
    const cache = fakeCache()
    const fetchFn = vi.fn(async () => new Response('audio'))
    const progress: number[] = []
    await downloadPack(pack, cache, fetchFn, '/probe/', (done) => progress.push(done))
    expect(fetchFn.mock.calls.map((c) => (c as unknown[])[0])).toEqual([
      '/probe/content/audio/a.mp3',
      '/probe/content/audio/b.mp3',
    ])
    expect(progress).toEqual([0, 100, 300])
    expect(await isPackDownloaded(pack, cache, '/probe/')).toBe(true)
  })

  it('skips files that are already cached', async () => {
    const cache = fakeCache(['/content/audio/a.mp3'])
    const fetchFn = vi.fn(async () => new Response('audio'))
    await downloadPack(pack, cache, fetchFn, '/')
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('throws on a failed request and keeps what was stored', async () => {
    const cache = fakeCache()
    const fetchFn = async (url: string) => (url.endsWith('b.mp3') ? new Response('', { status: 404 }) : new Response('ok'))
    await expect(downloadPack(pack, cache, fetchFn, '/')).rejects.toThrow(/404/)
    expect([...cache.urls]).toEqual(['/content/audio/a.mp3'])
    expect(await isPackDownloaded(pack, cache, '/')).toBe(false)
  })
})

describe('isPackDownloaded', () => {
  it('is false for a pack with no files', async () => {
    expect(await isPackDownloaded({ ...pack, files: [], bytes: 0 }, fakeCache(), '/')).toBe(false)
  })
})
