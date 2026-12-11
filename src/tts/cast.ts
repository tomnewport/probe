import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { z } from 'zod'
import { Id } from '../content/schema'
import { normaliseSpeaker, type Character } from '../content/cast'
import { characterImages, type CastEntry } from '../content/characters'

export { normaliseSpeaker, resolveSpeaker, type Voice } from '../content/cast'

/**
 * Reads the named cast and their Google Cloud TTS voices from the character sheets. The source
 * of truth is each sheet in `docs/characters/<characterId>.md`: its `# ` heading (name), its
 * opening line (role), its pose images and the JSON block under "## Voice assignment".
 */
export interface CastMember extends Character {
  /** The sheet's German audition line, for the voice preflight. */
  auditionLine: string
}

export type Cast = CastMember[]

const LANGUAGE = 'de-DE'

const VoiceAssignment = z.strictObject({
  characterId: Id,
  speakerAliases: z.array(z.string().trim().min(1)).min(1),
  voice: z.strictObject({
    languageCode: z.literal(LANGUAGE),
    name: z.string().regex(/^de-DE-[A-Za-z0-9-]+$/, 'voice.name must be a de-DE Google voice name'),
  }),
})

/** Parses one character sheet. `file` is used for error messages and must be named `<characterId>.md`. */
export function parseCastSheet(markdown: string, file: string): CastMember {
  const fail = (message: string): never => {
    throw new Error(`Invalid cast sheet ${file}: ${message}`)
  }
  const section = markdown.split(/^## Voice assignment\s*$/m)[1] ?? fail('no "## Voice assignment" section')
  const json = /```json\s*\n([\s\S]*?)\n```/.exec(section)?.[1] ?? fail('no ```json block under "## Voice assignment"')
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch (e) {
    return fail(`voice assignment is not valid JSON (${(e as Error).message})`)
  }
  const parsed = VoiceAssignment.safeParse(data)
  if (!parsed.success) fail(parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; '))
  const { characterId, speakerAliases, voice } = parsed.data!
  if (basename(file, '.md') !== characterId) fail(`characterId "${characterId}" does not match the file name`)
  const heading = /^# (.+)\n+([^\n]*)/m.exec(markdown) ?? fail('no "# <name>" heading')
  const name = heading[1].trim()
  // The opening line reads e.g. "Pförtner (stage-door keeper) · fictional recurring character for Probe."
  // The role is the part before the first " · ", without its English gloss in brackets.
  const role = heading[2].includes(' · ') ? heading[2].split(' · ')[0].replace(/\s*\([^)]*\)\s*$/, '').trim() : ''
  if (!role) fail('no "<role> · …" line under the "# <name>" heading')
  const poses = [...new Set([...markdown.matchAll(new RegExp(`\\]\\(${characterId.replaceAll('.', '\\.')}-([a-z0-9-]+)\\.png\\)`, 'g'))].map((m) => m[1]))]
  if (!poses.length) fail(`no pose images (${characterId}-<pose>.png)`)
  const auditionLine = /German audition line:\s*“([^”]+)”/.exec(section)?.[1]?.trim() ?? fail('no German audition line')
  return { characterId, name, role, speakerAliases, voice, poses, auditionLine }
}

/**
 * Checks the cast as a whole: character ids, voices and speaker aliases must each identify
 * one character, so a speaker never resolves ambiguously and no two characters share a voice.
 */
export function validateCast(cast: Cast, reservedVoices: readonly string[] = []): string[] {
  const errors: string[] = []
  const ids = new Map<string, string>()
  const voices = new Map<string, string>()
  const aliases = new Map<string, string>()
  for (const c of cast) {
    if (ids.has(c.characterId)) errors.push(`duplicate characterId "${c.characterId}"`)
    ids.set(c.characterId, c.characterId)
    const owner = voices.get(c.voice.name)
    if (owner) errors.push(`${c.characterId}: voice ${c.voice.name} is already assigned to ${owner}`)
    voices.set(c.voice.name, c.characterId)
    if (reservedVoices.includes(c.voice.name)) errors.push(`${c.characterId}: voice ${c.voice.name} is reserved (narration, the learner or an uncast role)`)
  }
  for (const c of cast) {
    for (const label of new Set([c.characterId, ...c.speakerAliases].map(normaliseSpeaker))) {
      const owner = aliases.get(label)
      if (owner && owner !== c.characterId) errors.push(`speaker alias "${label}" matches both ${owner} and ${c.characterId}`)
      aliases.set(label, c.characterId)
    }
  }
  return errors
}

/** Reads and validates every `*.md` sheet in `dir`. A missing directory is an empty cast. */
export function loadCast(dir: string, reservedVoices: readonly string[] = []): Cast {
  let files: string[]
  try {
    if (!statSync(dir).isDirectory()) return []
    files = readdirSync(dir).filter((f) => f.endsWith('.md')).sort()
  } catch {
    return []
  }
  const cast = files.map((f) => parseCastSheet(readFileSync(join(dir, f), 'utf8'), f))
  const errors = validateCast(cast, reservedVoices)
  for (const c of cast) {
    for (const pose of c.poses) if (!existsSync(join(dir, `${c.characterId}-${pose}.png`))) errors.push(`${c.characterId}: pose image ${c.characterId}-${pose}.png not found`)
  }
  if (errors.length) throw new Error(`Invalid cast in ${dir}:\n${errors.map((e) => `  - ${e}`).join('\n')}`)
  return cast
}

/**
 * The cast as the app sees it (`content/cast.json`): everything but the generator-only audition
 * line, plus the web-sized images (`imageVersion` gives each image's content hash).
 */
export const appCast = (cast: Cast, imageVersion?: (path: string) => string | undefined): CastEntry[] =>
  cast.map(({ auditionLine: _, ...c }) => ({ ...c, images: characterImages(c, imageVersion) }))
