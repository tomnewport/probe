import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { loadCast } from '../tts/cast'
import { AVATAR_BUDGET, AVATAR_SIZE, avatarImagePath, POSE_BUDGET, POSE_HEIGHT, poseImagePath } from '../content/characters'

// Checks the committed output of `npm run characters` (public/characters/) against the cast and the size budgets.
const sheetsDir = fileURLToPath(new URL('../../docs/characters', import.meta.url))
const publicDir = fileURLToPath(new URL('../../public', import.meta.url))
const cast = loadCast(sheetsDir)

const poses = cast.flatMap((c) => c.poses.map((pose) => poseImagePath(c.characterId, pose)))
const avatars = cast.map((c) => avatarImagePath(c.characterId))

/** Reads the extended WebP header: alpha flag and canvas size. */
function webpInfo(data: Buffer) {
  expect(data.toString('ascii', 0, 4)).toBe('RIFF')
  expect(data.toString('ascii', 8, 12)).toBe('WEBP')
  expect(data.toString('ascii', 12, 16)).toBe('VP8X')
  return { alpha: (data[20] & 0x10) !== 0, width: data.readUIntLE(24, 3) + 1, height: data.readUIntLE(27, 3) + 1 }
}

const read = (path: string) => readFileSync(join(publicDir, path))

describe('web-sized character images', () => {
  it('exist for every pose and character in the cast, with nothing stale', () => {
    expect(poses).toHaveLength(30)
    expect(readdirSync(join(publicDir, 'characters')).sort()).toEqual([...poses, ...avatars].map((p) => p.split('/')[1]).sort())
  })

  it.each(poses)(`%s is a transparent WebP about ${POSE_HEIGHT} px tall, within ${POSE_BUDGET} bytes`, (path) => {
    const data = read(path)
    expect(data.length).toBeLessThanOrEqual(POSE_BUDGET)
    const info = webpInfo(data)
    expect(info.alpha).toBe(true)
    expect(info.height).toBe(POSE_HEIGHT)
  })

  it.each(avatars)(`%s is a transparent square WebP of ${AVATAR_SIZE} px, within ${AVATAR_BUDGET} bytes`, (path) => {
    const data = read(path)
    expect(data.length).toBeLessThanOrEqual(AVATAR_BUDGET)
    expect(webpInfo(data)).toEqual({ alpha: true, width: AVATAR_SIZE, height: AVATAR_SIZE })
  })

  it.each(poses)('%s keeps a transparent background and its pale outer rim', async (path) => {
    const { data, info } = await sharp(read(path)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const px = (x: number, y: number) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)]
    for (const [x, y] of [[0, 0], [info.width - 1, 0], [0, info.height - 1], [info.width - 1, info.height - 1]]) expect(px(x, y)[3]).toBe(0)
    // Walking in from the left edge at mid-height, the first solid pixel is the pale rim, not the dark outline.
    const y = Math.floor(info.height / 2)
    let x = 0
    while (x < info.width && px(x, y)[3] < 224) x++
    const [r, g, b] = px(x, y)
    expect(Math.min(r, g, b)).toBeGreaterThan(180)
  })
})
