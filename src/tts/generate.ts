import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { generatedManifest, TTS_DIR, TTS_MANIFEST, type ClipPlan, type ClipRequest } from './plan'

/** True for a non-empty file that starts like an MP3 (ID3 tag or MPEG frame sync). */
export function isValidClip(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false
    const head = readFileSync(path).subarray(0, 3)
    return head.length === 3 && (head.toString('latin1') === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0))
  } catch {
    return false
  }
}

/** Clips the plan needs that aren't on disk yet: these, and only these, cost an API call. */
export function missingClips(contentDir: string, plan: ClipPlan): ClipRequest[] {
  const seen = new Set<string>()
  return plan.clips.filter((c) => {
    if (seen.has(c.key)) return false
    seen.add(c.key)
    return !isValidClip(join(contentDir, c.file))
  })
}

export interface GenerateResult {
  /** Distinct clips the content needs. */
  needed: number
  reused: number
  synthesized: ClipRequest[]
  /** Clip files no longer needed, removed. */
  removed: string[]
}

/**
 * Brings `content/tts/` in line with the plan: reuses every valid clip already there (from
 * `main` and the pending `tts` branch), synthesises only missing ones, removes clips nothing
 * needs any more and rewrites the manifest. `synthesizeClip` returns the encoded MP3.
 */
export async function generate(
  contentDir: string,
  plan: ClipPlan,
  synthesizeClip: (clip: ClipRequest) => Promise<Uint8Array>,
): Promise<GenerateResult> {
  const dir = join(contentDir, TTS_DIR)
  mkdirSync(dir, { recursive: true })
  const missing = missingClips(contentDir, plan)
  for (const clip of missing) {
    const mp3 = await synthesizeClip(clip)
    writeFileSync(join(contentDir, clip.file), mp3)
  }
  const needed = new Set(plan.clips.map((c) => c.file))
  const removed: string[] = []
  for (const f of readdirSync(dir).sort()) {
    const file = `${TTS_DIR}/${f}`
    if (f.endsWith('.mp3') && !needed.has(file)) {
      rmSync(join(dir, f))
      removed.push(file)
    }
  }
  writeFileSync(join(contentDir, TTS_MANIFEST), `${JSON.stringify(generatedManifest(plan), null, 2)}\n`)
  return { needed: needed.size, reused: needed.size - missing.length, synthesized: missing, removed }
}
