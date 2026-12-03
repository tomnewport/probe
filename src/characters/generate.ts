import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp, { type Sharp } from 'sharp'
import type { Character } from '../content/cast'
import { AVATAR_BUDGET, AVATAR_SIZE, avatarImagePath, POSE_BUDGET, POSE_HEIGHT, poseImagePath } from '../content/characters'

/**
 * Developer-run generator for the web-sized character images (`npm run characters`). It needs
 * `sharp` (a devDependency); `npm run build` only copies the committed output from `public/`.
 */

/** WebP qualities tried in order; the first result within budget is kept. */
export const QUALITIES = [90, 85, 80, 75, 70, 65, 60, 55, 50, 45, 40]

/**
 * Encodes as lossy WebP with full-quality alpha (keeps the pale rim and soft edges), at the best
 * quality within `budget`, trying `qualities` in order.
 */
export async function encodeWithin(image: Sharp, budget: number, label: string, qualities = QUALITIES): Promise<Buffer> {
  const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const raw = { raw: { width: info.width, height: info.height, channels: info.channels } } as const
  for (const quality of qualities) {
    const out = await sharp(data, raw).webp({ quality, alphaQuality: 100, effort: 6, smartSubsample: true }).toBuffer()
    if (out.length <= budget) return out
  }
  throw new Error(`${label}: cannot fit within ${budget} bytes at WebP quality ${qualities.at(-1)}`)
}

/** A pose scaled to `POSE_HEIGHT` px tall, keeping its aspect ratio and transparency. */
export const posePipeline = (png: string) => sharp(png).resize({ height: POSE_HEIGHT, kernel: 'lanczos3' })

/**
 * The square head-and-shoulders crop of a (full-length, transparent) pose: the top of the
 * figure, as tall as `share` of its height, centred on the figure's opaque pixels in that band.
 */
export async function avatarPipeline(png: string, share = 0.5) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const { width, height, channels } = info
  const alpha = (x: number, y: number) => data[(y * width + x) * channels + 3]
  let top = 0
  while (top < height - 1 && !rowHasInk(top)) top++
  let bottom = height - 1
  while (bottom > top && !rowHasInk(bottom)) bottom--
  function rowHasInk(y: number) {
    for (let x = 0; x < width; x++) if (alpha(x, y) > 32) return true
    return false
  }
  const side = Math.max(1, Math.round((bottom - top + 1) * share))
  let sum = 0
  let count = 0
  for (let y = top; y < Math.min(height, top + side); y++) {
    for (let x = 0; x < width; x++) {
      const a = alpha(x, y)
      sum += x * a
      count += a
    }
  }
  const centre = count ? sum / count : width / 2
  // Pad with transparency so the square can sit anywhere, then crop it.
  const pad = side
  const left = Math.round(centre - side / 2) + pad
  const square = await sharp(data, { raw: { width, height, channels } })
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer()
  // A small margin above the head, so the rim isn't clipped at the top.
  const margin = Math.round(side * 0.06)
  return sharp(square)
    .extract({ left, top: top + pad - margin, width: side, height: side })
    .resize(AVATAR_SIZE, AVATAR_SIZE, { kernel: 'lanczos3' })
}

export interface Written {
  file: string
  bytes: number
}

/**
 * Writes every pose and one avatar (from the `neutral` pose, or the first) per character into
 * `outDir`, and removes stale `.webp` files there. `sheetsDir` holds `<characterId>-<pose>.png`.
 */
export async function generateCharacterImages(cast: readonly Character[], sheetsDir: string, outDir: string): Promise<Written[]> {
  mkdirSync(outDir, { recursive: true })
  const written: Written[] = []
  const keep = new Set<string>()
  const write = (path: string, data: Buffer) => {
    const file = path.split('/').at(-1)!
    writeFileSync(join(outDir, file), data)
    keep.add(file)
    written.push({ file, bytes: data.length })
  }
  for (const c of cast) {
    const png = (pose: string) => join(sheetsDir, `${c.characterId}-${pose}.png`)
    for (const pose of c.poses) {
      write(poseImagePath(c.characterId, pose), await encodeWithin(posePipeline(png(pose)), POSE_BUDGET, `${c.characterId}-${pose}`))
    }
    const avatarPose = c.poses.includes('neutral') ? 'neutral' : c.poses[0]
    write(avatarImagePath(c.characterId), await encodeWithin(await avatarPipeline(png(avatarPose)), AVATAR_BUDGET, `${c.characterId}-avatar`))
  }
  for (const f of readdirSync(outDir)) if (f.endsWith('.webp') && !keep.has(f)) rmSync(join(outDir, f))
  return written
}
