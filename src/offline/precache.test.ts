import { afterAll, describe, expect, it } from 'vitest'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

// Builds the real app (with the PWA plugin) and checks what the service worker precaches.
const root = fileURLToPath(new URL('../..', import.meta.url))
const outDir = mkdtempSync(join(tmpdir(), 'probe-sw-'))
afterAll(() => rmSync(outDir, { recursive: true, force: true }))

describe('service worker', async () => {
  await build({ root, configFile: join(root, 'vite.config.ts'), logLevel: 'silent', build: { outDir, emptyOutDir: true } })
  const sw = readFileSync(join(outDir, 'sw.js'), 'utf8')

  it('precaches the app shell and core content', () => {
    for (const url of ['index.html', 'content/bundle.json', 'content/packs.json']) {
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

  it('does not precache character images, and caches each one in probe-images when first shown', () => {
    const precached = [...sw.matchAll(/"?url"?:\s*["']([^"']+)["']/g)].map((m) => m[1])
    expect(precached).toContain('index.html')
    expect(precached.filter((url) => url.includes('characters') || url.endsWith('.webp'))).toEqual([])
    expect(readdirSync(join(outDir, 'characters'))).toContain('karl-reward.webp')
    expect(sw).toMatch(/"?cacheName"?:\s*["']probe-images["']/)
    expect(sw).toContain('/characters/')
  })
})
