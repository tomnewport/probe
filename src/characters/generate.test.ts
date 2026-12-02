import { describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { encodeWithin } from './generate'

const square = (size: number) => sharp({ create: { width: size, height: size, channels: 4, background: { r: 250, g: 240, b: 230, alpha: 0.5 } } })

describe('encodeWithin', () => {
  it('writes a WebP that keeps its alpha channel and fits the budget', async () => {
    const out = await encodeWithin(square(64), 5_000, 'test')
    expect(out.length).toBeLessThanOrEqual(5_000)
    const meta = await sharp(out).metadata()
    expect(meta).toMatchObject({ format: 'webp', width: 64, height: 64, hasAlpha: true })
  })

  it('fails rather than writing an image over budget', async () => {
    const noise = sharp(Buffer.from(Array.from({ length: 48 * 48 * 4 }, (_, i) => (i * 2654435761) % 251)), { raw: { width: 48, height: 48, channels: 4 } })
    await expect(encodeWithin(noise, 100, 'noise')).rejects.toThrow(/noise: cannot fit within 100 bytes/)
  })
})
