import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { z } from 'zod'
import { Id } from '../content/schema'

/**
 * The named cast and their Google Cloud TTS voices. The source of truth is the JSON block
 * under "## Voice assignment" in each sheet in `docs/characters/<characterId>.md`.
 */
export interface Voice {
  languageCode: string
  name: string
}

export interface CastMember {
  characterId: string
  /** Display name, from the sheet's `# ` heading. */
  name: string
  speakerAliases: string[]
  voice: Voice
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

/** Case-, accent-form- and whitespace-insensitive form of a speaker label. */
export const normaliseSpeaker = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('de-DE')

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
  const name = /^# (.+)$/m.exec(markdown)?.[1]?.trim() ?? fail('no "# <name>" heading')
  const auditionLine = /German audition line:\s*“([^”]+)”/.exec(section)?.[1]?.trim() ?? fail('no German audition line')
  return { characterId, name, speakerAliases, voice, auditionLine }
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
    if (reservedVoices.includes(c.voice.name)) errors.push(`${c.characterId}: voice ${c.voice.name} is reserved for narration`)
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
  if (errors.length) throw new Error(`Invalid cast in ${dir}:\n${errors.map((e) => `  - ${e}`).join('\n')}`)
  return cast
}

/** Finds the character a speaker label or character id refers to. */
export function findCharacter(cast: Cast, label: string): CastMember | undefined {
  const key = normaliseSpeaker(label)
  return cast.find((c) => c.characterId === key || c.speakerAliases.some((a) => normaliseSpeaker(a) === key))
}
