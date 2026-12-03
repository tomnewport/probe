import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { encodeWithin, QUALITIES } from '../characters/generate'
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
  type MediaEntry,
  type MediaManifest,
  type PlannedMedia,
} from './manifest'
import { MANIFEST_FILE, planFromRepo } from './repo'

/**
 * Developer-run generator for the web copies of reactions and scenes (`npm run media`). It needs
 * ffmpeg (with libvpx-vp9 and libx264) and `sharp`; `npm run build` only copies the committed
 * output from `public/media/` and bundles `src/media/manifest.json`.
 */

function ffmpeg(args: string[]): Buffer {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { maxBuffer: 64 * 1024 * 1024 })
  if (r.error) throw new Error(`ffmpeg is needed for npm run media: ${r.error.message}`)
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr.toString().trim()}`)
  return r.stdout
}

/** One PNG frame (RGBA) out of ffmpeg, after `filter`. Reaction masters are decoded with libvpx-vp9 so alpha survives. */
const pngFrame = (input: string, filter: string, alpha: boolean) =>
  ffmpeg([...(alpha ? ['-c:v', 'libvpx-vp9'] : []), '-i', input, '-vf', filter, '-fps_mode', 'passthrough', '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', 'pipe:1'])

const size = REACTION_FRAME_SIZE
/**
 * WebP qualities tried for sprite sheets and scene posters. They start lower than the character
 * images': each frame is small and moves, and this keeps a lesson's prefetch near 0.5 MB.
 */
const SHEET_QUALITIES = QUALITIES.filter((q) => q <= 80)
/** H.264 CRF values tried for scenes, best first. 28 gives about 180 KB per scene. */
const SCENE_CRFS = [28, 30, 32, 34]
/** Every other frame of the 24 fps master (12 frames at 12 fps), scaled and tiled 4×3. */
export const SPRITE_FILTER = `select='not(mod(n\\,2))',scale=${size}:${size}:flags=lanczos,format=rgba,tile=${REACTION_COLUMNS}x${REACTION_ROWS}`
export const POSTER_FILTER = (w: number, h: number) => `select='eq(n\\,0)',scale=${w}:${h}:flags=lanczos,format=rgba`

/** Opaque WebP at the best quality within `budget`. */
async function opaqueWebpWithin(png: Buffer, budget: number, label: string) {
  for (const quality of SHEET_QUALITIES) {
    const out = await sharp(png).removeAlpha().webp({ quality, effort: 6 }).toBuffer()
    if (out.length <= budget) return out
  }
  throw new Error(`${label}: cannot fit within ${budget} bytes as WebP`)
}

/** Silent 960×540 H.264 MP4 with the index up front (`+faststart`), at the best quality within budget. */
function sceneVideo(input: string, label: string, tmp: string) {
  const out = join(tmp, 'scene.mp4')
  for (const crf of SCENE_CRFS) {
    ffmpeg([
      '-i', input, '-an', '-sn', '-dn', '-map_metadata', '-1',
      '-vf', `scale=${SCENE_WIDTH}:${SCENE_HEIGHT}:flags=lanczos,format=yuv420p`,
      '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'slow', '-crf', String(crf),
      '-movflags', '+faststart', out,
    ])
    const data = readFileSync(out)
    if (data.length <= SCENE_VIDEO_BUDGET) return data
  }
  throw new Error(`${label}: cannot fit within ${SCENE_VIDEO_BUDGET} bytes as H.264`)
}

const hash = (data: Buffer) => createHash('sha256').update(data).digest('hex').slice(0, 8)

export interface Written {
  file: string
  bytes: number
}

/**
 * Writes the web copies of every selected asset to `public/media/` (removing stale ones) and the
 * manifest to `src/media/manifest.json`. Filenames carry a content hash, e.g.
 * `media/reaction-karl-teaching-001.1a2b3c4d.webp`.
 */
export async function generateMedia(root: string): Promise<Written[]> {
  const { selection, items } = planFromRepo(root)
  const outDir = join(root, 'public', MEDIA_DIR)
  mkdirSync(outDir, { recursive: true })
  const tmp = mkdtempSync(join(tmpdir(), 'probe-media-'))
  const written: Written[] = []
  const keep = new Set<string>()
  const write = (name: string, ext: string, data: Buffer) => {
    const file = `${name}.${hash(data)}.${ext}`
    writeFileSync(join(outDir, file), data)
    keep.add(file)
    written.push({ file, bytes: data.length })
    return `${MEDIA_DIR}/${file}`
  }
  const entries: MediaEntry[] = []
  try {
    for (const item of items) entries.push(await webCopy(item))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }

  async function webCopy({ source, ...item }: PlannedMedia): Promise<MediaEntry> {
    const input = join(root, source)
    if (!existsSync(input)) throw new Error(`${item.id}: master ${source} not found`)
    if (item.family === 'reaction') {
      const sheet = await encodeWithin(sharp(pngFrame(input, SPRITE_FILTER, true)), SPRITE_BUDGET, item.id, SHEET_QUALITIES)
      const poster = await encodeWithin(sharp(pngFrame(input, POSTER_FILTER(size, size), true)), REACTION_POSTER_BUDGET, `${item.id} poster`)
      return { ...item, src: write(item.id, 'webp', sheet), poster: write(`${item.id}-poster`, 'webp', poster) }
    }
    const video = sceneVideo(input, item.id, tmp)
    const poster = await opaqueWebpWithin(pngFrame(input, POSTER_FILTER(SCENE_WIDTH, SCENE_HEIGHT), false), SCENE_POSTER_BUDGET, `${item.id} poster`)
    return { ...item, src: write(item.id, 'mp4', video), poster: write(`${item.id}-poster`, 'webp', poster) }
  }

  for (const f of readdirSync(outDir)) if (!keep.has(f)) rmSync(join(outDir, f))
  const manifest: MediaManifest = { fallbackScene: selection.fallbackScene, entries }
  writeFileSync(join(root, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`)
  return written
}
