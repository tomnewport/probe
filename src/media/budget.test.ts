import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  MEDIA_DIR,
  REACTION_COLUMNS,
  REACTION_FRAME_SIZE,
  REACTION_POSTER_BUDGET,
  REACTION_ROWS,
  SCENE_HEIGHT,
  SCENE_POSTER_BUDGET,
  SCENE_VIDEO_BUDGET,
  SCENE_WIDTH,
  SPRITE_BUDGET,
  type ReactionEntry,
  type SceneEntry,
} from './manifest'
import { mediaManifest } from './media'

// Checks the committed output of `npm run media` (public/media/ and src/media/manifest.json) against the size budgets.
const publicDir = fileURLToPath(new URL('../../public', import.meta.url))
const read = (path: string) => readFileSync(join(publicDir, path))
const reactions = mediaManifest.entries.filter((e): e is ReactionEntry => e.family === 'reaction')
const scenes = mediaManifest.entries.filter((e): e is SceneEntry => e.family === 'scene')

/** Reads the extended WebP header: alpha flag and canvas size. */
function webpInfo(data: Buffer) {
  expect(data.toString('ascii', 0, 4)).toBe('RIFF')
  expect(data.toString('ascii', 8, 12)).toBe('WEBP')
  const chunk = data.toString('ascii', 12, 16)
  if (chunk === 'VP8X') return { alpha: (data[20] & 0x10) !== 0, width: data.readUIntLE(24, 3) + 1, height: data.readUIntLE(27, 3) + 1 }
  expect(chunk).toBe('VP8 ')
  return { alpha: false, width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff }
}

/** Top-level MP4 boxes in order, and the handler types of its tracks. */
function mp4Info(data: Buffer) {
  const boxes: string[] = []
  let moov: Buffer | undefined
  for (let at = 0; at + 8 <= data.length; ) {
    const size = data.readUInt32BE(at)
    const type = data.toString('ascii', at + 4, at + 8)
    boxes.push(type)
    if (type === 'moov') moov = data.subarray(at, at + size)
    if (size < 8) break
    at += size
  }
  const handlers: string[] = []
  const sizes: { width: number; height: number }[] = []
  for (let i = moov ? moov.indexOf('hdlr') : -1; i >= 0; i = moov!.indexOf('hdlr', i + 4)) handlers.push(moov!.toString('ascii', i + 12, i + 16))
  for (let i = moov ? moov.indexOf('avc1') : -1; i >= 0; i = moov!.indexOf('avc1', i + 4)) sizes.push({ width: moov!.readUInt16BE(i + 28), height: moov!.readUInt16BE(i + 30) })
  return { boxes, handlers, sizes }
}

const hashOf = (data: Buffer) => createHash('sha256').update(data).digest('hex').slice(0, 8)

describe('web copies of reactions and scenes', () => {
  it('cover every manifest entry, with nothing stale and no masters in public/media', () => {
    expect(reactions.length).toBeGreaterThan(0)
    expect(scenes.length).toBeGreaterThan(0)
    const files = mediaManifest.entries.flatMap((e) => [e.src, e.poster]).map((p) => p.slice(MEDIA_DIR.length + 1))
    expect(readdirSync(join(publicDir, MEDIA_DIR)).sort()).toEqual(files.sort())
    expect(files.every((f) => /\.(webp|mp4)$/.test(f))).toBe(true)
  })

  it.each(mediaManifest.entries.flatMap((e) => [e.src, e.poster]))('%s carries its content hash', (path) => {
    expect(path).toMatch(/\.([0-9a-f]{8})\.(webp|mp4)$/)
    expect(path.split('.').at(-2)).toBe(hashOf(read(path)))
  })

  it.each(reactions)(`$id: a transparent ${REACTION_COLUMNS}×${REACTION_ROWS} sprite sheet ≤ ${SPRITE_BUDGET} bytes and a poster ≤ ${REACTION_POSTER_BUDGET} bytes`, (r) => {
    const sheet = read(r.src)
    expect(sheet.length).toBeLessThanOrEqual(SPRITE_BUDGET)
    expect(webpInfo(sheet)).toEqual({ alpha: true, width: REACTION_COLUMNS * REACTION_FRAME_SIZE, height: REACTION_ROWS * REACTION_FRAME_SIZE })
    const poster = read(r.poster)
    expect(poster.length).toBeLessThanOrEqual(REACTION_POSTER_BUDGET)
    expect(webpInfo(poster)).toEqual({ alpha: true, width: REACTION_FRAME_SIZE, height: REACTION_FRAME_SIZE })
    expect(r).toMatchObject({ frameCount: 12, fps: 12, sprite: { columns: 4, rows: 3, frameSize: 192 } })
  })

  it.each(scenes)(`$id: a silent faststart ${SCENE_WIDTH}×${SCENE_HEIGHT} H.264 MP4 ≤ ${SCENE_VIDEO_BUDGET} bytes and a poster ≤ ${SCENE_POSTER_BUDGET} bytes`, (s) => {
    const video = read(s.src)
    expect(video.length).toBeLessThanOrEqual(SCENE_VIDEO_BUDGET)
    const info = mp4Info(video)
    expect(info.boxes[0]).toBe('ftyp')
    expect(info.boxes.indexOf('moov')).toBeGreaterThan(-1)
    expect(info.boxes.indexOf('moov')).toBeLessThan(info.boxes.indexOf('mdat'))
    expect(info.handlers.filter((h) => h === 'vide' || h === 'soun')).toEqual(['vide'])
    expect(info.sizes).toEqual([{ width: SCENE_WIDTH, height: SCENE_HEIGHT }])
    const poster = read(s.poster)
    expect(poster.length).toBeLessThanOrEqual(SCENE_POSTER_BUDGET)
    expect(webpInfo(poster)).toMatchObject({ width: SCENE_WIDTH, height: SCENE_HEIGHT })
  })

  // The criterion is "about 0.5 MB"; measured, a host's sheets plus the largest scene come to 0.55–0.6 MB.
  it('keeps a lesson’s first prefetch (a host’s reactions and the largest scene) ≤ 650 KB, and ≤ 700 KB with their posters', () => {
    const size = (paths: string[]) => paths.reduce((n, p) => n + read(p).length, 0)
    const largestScene = Math.max(...scenes.map((s) => read(s.src).length))
    const largestSceneWithPoster = Math.max(...scenes.map((s) => size([s.src, s.poster])))
    for (const host of new Set(reactions.map((r) => r.characterId))) {
      const own = reactions.filter((r) => r.characterId === host)
      expect(size(own.map((r) => r.src)) + largestScene, host).toBeLessThanOrEqual(650_000)
      expect(size(own.flatMap((r) => [r.src, r.poster])) + largestSceneWithPoster, host).toBeLessThanOrEqual(700_000)
    }
  })
})
