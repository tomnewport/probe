import { afterAll, describe, expect, it } from 'vitest'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { mediaManifest } from '../media/media'

// Builds the real app (with the PWA plugin) and checks what the service worker precaches.
const root = fileURLToPath(new URL('../..', import.meta.url))
const outDir = mkdtempSync(join(tmpdir(), 'probe-sw-'))
afterAll(() => rmSync(outDir, { recursive: true, force: true }))

describe('service worker', async () => {
  await build({ root, configFile: join(root, 'vite.config.ts'), logLevel: 'silent', build: { outDir, emptyOutDir: true } })
  const sw = readFileSync(join(outDir, 'sw.js'), 'utf8')

  it('precaches the app shell and core content', () => {
    for (const url of ['index.html', 'content/bundle.json', 'content/packs.json', 'content/video-feed.json']) {
      expect(sw).toMatch(new RegExp(`"?url"?:\\s*["']${url.replace(/\./g, '\\.')}["']`))
    }
  })

  it('precaches engraved score excerpts, so score drills work offline', () => {
    for (const url of ['content/scores/abendlied/excerpt.svg', 'content/scores/abendlied/map.json']) {
      expect(sw).toMatch(new RegExp(`"?url"?:\\s*["']${url.replace(/\./g, '\\.')}["']`))
    }
  })

  it('does not precache audio, and serves downloaded audio from the pack cache', () => {
    expect(sw).not.toMatch(/"?url"?:\s*["'][^"']*\.(mp3|m4a|ogg|opus|wav)["']/)
    expect(sw).toMatch(/"?cacheName"?:\s*["']probe-audio["']/)
    expect(sw).toContain('RangeRequestsPlugin')
  })

  it('ships feed videos without precaching them and supports cached range playback', () => {
    expect(sw).not.toMatch(/"?url"?:\s*["'][^"']*feed-videos[^"']*["']/)
    expect(readdirSync(join(outDir, 'feed-videos')).filter((p) => p.endsWith('.mp4'))).toHaveLength(10)
    expect(sw).toMatch(/"?cacheName"?:\s*["']probe-feed-videos["']/)
    expect(sw).toContain('RangeRequestsPlugin')
  })

  it('does not precache character images, and caches each one in probe-images when first shown', () => {
    const precached = [...sw.matchAll(/"?url"?:\s*["']([^"']+)["']/g)].map((m) => m[1])
    expect(precached).toContain('index.html')
    // The fallback reward scene's poster (media/) is the one WebP that is precached; see below.
    expect(precached.filter((url) => url.includes('characters') || (url.endsWith('.webp') && !url.startsWith('media/')))).toEqual([])
    expect(readdirSync(join(outDir, 'characters'))).toContain('karl-reward.webp')
    expect(sw).toMatch(/"?cacheName"?:\s*["']probe-images["']/)
  })

  it('routes versioned character image URLs, and nothing else, to the image cache', () => {
    // The route's RegExp is serialised into sw.js as a literal; pull it out and try it on real URLs.
    const m = sw.match(/registerRoute\(\/(.+?)\/,\s*new \w+\.CacheFirst\(\{\s*"?cacheName"?:\s*["']probe-images["']/)
    expect(m).not.toBeNull()
    const pattern = new RegExp(m![1])
    expect(pattern.test('https://x.example/probe/characters/karl-reward.webp?v=0123abcd')).toBe(true)
    expect(pattern.test('https://x.example/characters/karl-avatar.webp')).toBe(true)
    expect(pattern.test('https://x.example/probe/characters/karl/notes.json')).toBe(false)
    expect(pattern.test('https://x.example/probe/content/characters/karl.mp3')).toBe(false)
  })

  it('precaches only the fallback scene and its poster from the character media', () => {
    const precached = [...sw.matchAll(/"?url"?:\s*["']([^"']+)["']/g)].map((m) => m[1])
    const fallback = mediaManifest.entries.find((e) => e.id === mediaManifest.fallbackScene)!
    expect(fallback.family).toBe('scene')
    expect(precached.filter((url) => url.startsWith('media/')).sort()).toEqual([fallback.src, fallback.poster].sort())
    expect(precached.filter((url) => url.includes('animations') || url.endsWith('.webm'))).toEqual([])
    // Every web copy is deployed; the masters in docs/ are not.
    expect(readdirSync(join(outDir, 'media')).sort()).toEqual(mediaManifest.entries.flatMap((e) => [e.src, e.poster]).map((p) => p.slice('media/'.length)).sort())
    expect(readdirSync(outDir)).not.toContain('docs')
  })

  it('serves reactions and scenes from probe-media: cache first, range requests, only 200s, about 100 entries', () => {
    const m = sw.match(/registerRoute\(\/(.+?)\/,\s*new \w+\.CacheFirst\(\{\s*"?cacheName"?:\s*["']probe-media["'],\s*"?plugins"?:\s*\[([^\]]*\[[^\]]*\][^\]]*)\]/)
    expect(m).not.toBeNull()
    const pattern = new RegExp(m![1])
    expect(pattern.test('https://x.example/probe/media/reaction-karl-teaching-001.0123abcd.webp')).toBe(true)
    expect(pattern.test('https://x.example/media/balcony-klose-berger-001.0123abcd.mp4')).toBe(true)
    expect(pattern.test('https://x.example/probe/characters/karl-reward.webp')).toBe(false)
    expect(pattern.test('https://x.example/probe/feed-videos/a.mp4')).toBe(false)
    expect(pattern.test('https://x.example/probe/media/manifest.json')).toBe(false)
    const plugins = m![2]
    expect(plugins).toContain('RangeRequestsPlugin')
    expect(plugins).toMatch(/CacheableResponsePlugin\(\{\s*"?statuses"?:\s*\[200\]\s*\}\)/)
    expect(plugins).toMatch(/ExpirationPlugin\(\{\s*"?maxEntries"?:\s*100\s*\}\)/)
  })
})
