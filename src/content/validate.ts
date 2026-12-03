import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { ContentBundle, type LessonType } from './schema'
import { checkSpeakers } from './cast'
import { bundleScenes } from './scenes'
import { loadCast, type Cast } from '../tts/cast'
import { FALLBACK_VOICES } from '../tts/plan'

export type ValidationResult =
  | { ok: true; bundle: ContentBundle }
  | { ok: false; errors: string[] }

const lessonCollection = {
  vocab: 'vocab',
  grammar: 'grammar',
  conversation: 'conversations',
  story: 'stories',
  score: 'scores',
} as const satisfies Record<LessonType, keyof ContentBundle>

/** Checks shape (schema), then that ids are unique and every reference resolves. */
export function validateContent(data: unknown): ValidationResult {
  const parsed = ContentBundle.safeParse(data)
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    }
  }
  const bundle = parsed.data
  const errors: string[] = []

  // Ids are unique across the whole bundle, so a bare id identifies one record.
  const kindOf = new Map<string, keyof ContentBundle>()
  for (const kind of Object.keys(bundle) as (keyof ContentBundle)[]) {
    const records = bundle[kind]
    if (!Array.isArray(records)) continue
    records.forEach((record, index) => {
      const existing = kindOf.get(record.id)
      if (existing) errors.push(`${kind}.${index}.id: duplicate id "${record.id}" (also in ${existing})`)
      else kindOf.set(record.id, kind)
    })
  }

  const expect = (path: string, id: string, kind: keyof ContentBundle) => {
    const actual = kindOf.get(id)
    if (actual !== kind) {
      errors.push(`${path}: "${id}" ${actual ? `is in ${actual}, expected ${kind}` : `does not match any ${kind} record`}`)
    }
  }
  const expectAudio = (path: string, id: string | undefined) => {
    if (id !== undefined) expect(`${path}.audioId`, id, 'audio')
  }

  bundle.tracks.forEach((t, i) => t.lessonIds.forEach((id, j) => expect(`tracks.${i}.lessonIds.${j}`, id, 'lessons')))
  bundle.lessons.forEach((l, i) =>
    l.itemIds.forEach((id, j) => expect(`lessons.${i}.itemIds.${j}`, id, lessonCollection[l.type])),
  )
  bundle.vocab.forEach((v, i) => expectAudio(`vocab.${i}`, v.audioId))
  bundle.grammar.forEach((g, i) => {
    g.examples.forEach((e, j) => expectAudio(`grammar.${i}.examples.${j}`, e.audioId))
    // Variation ids only need to be unique within their pattern; card ids prefix the pattern id.
    const seen = new Set<string>()
    g.variations.forEach((v, j) => {
      if (seen.has(v.id)) errors.push(`grammar.${i}.variations.${j}.id: duplicate variation id "${v.id}" in ${g.id}`)
      seen.add(v.id)
    })
  })
  bundle.conversations.forEach((c, i) => {
    expectAudio(`conversations.${i}`, c.audioId)
    c.replies?.forEach((r, j) => expect(`conversations.${i}.replies.${j}.next`, r.next, 'conversations'))
  })
  bundle.stories.forEach((s, i) => expectAudio(`stories.${i}`, s.audioId))
  bundle.scores.forEach((s, i) => {
    expectAudio(`scores.${i}`, s.audioId)
    const seen = new Set<string>()
    s.markings?.forEach((m, j) => {
      if (seen.has(m.markingId)) errors.push(`scores.${i}.markings.${j}.markingId: duplicate marking "${m.markingId}" in ${s.id}`)
      seen.add(m.markingId)
      expect(`scores.${i}.markings.${j}.vocabId`, m.vocabId, 'vocab')
      expect(`scores.${i}.markings.${j}.usageId`, m.usageId, 'vocab')
    })
    if (s.markings?.length && !s.map) errors.push(`scores.${i}.markings: marking cards need the excerpt's map`)
  })
  bundle.lines.forEach((l, i) => expectAudio(`lines.${i}`, l.audioId))
  for (const { path, scene } of bundleScenes(bundle)) scene.lines.forEach((l, i) => expectAudio(`${path}.lines.${i}`, l.audioId))

  return errors.length ? { ok: false, errors } : { ok: true, bundle }
}

/** Reads and validates a content bundle file; throws with every problem listed. */
export function loadContentFile(file: string): ContentBundle {
  let data: unknown
  try {
    data = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new Error(`Invalid content in ${file}: ${(e as Error).message}`)
  }
  const result = validateContent(data)
  if (!result.ok) {
    throw new Error(`Invalid content in ${file}:\n${result.errors.map((e) => `  - ${e}`).join('\n')}`)
  }
  return result.bundle
}

/** Default cast location: `docs/characters` next to the content folder. */
export const defaultCastDir = (file: string) => resolve(dirname(file), '../docs/characters')

/**
 * Reads and validates the content bundle and the cast sheets, then checks every speaker
 * against the cast. Throws on invalid content, an invalid cast or an unknown `characterId`;
 * returns warnings for speakers with no cast match.
 */
export function loadContentWithCast(file: string, castDir = defaultCastDir(file)): { bundle: ContentBundle; cast: Cast; warnings: string[] } {
  const cast = loadCast(castDir, FALLBACK_VOICES.map((v) => v.name))
  const bundle = loadContentFile(file)
  const { errors, warnings } = checkSpeakers(bundle, cast)
  if (errors.length) throw new Error(`Invalid content in ${file}:\n${errors.map((e) => `  - ${e}`).join('\n')}`)
  return { bundle, cast, warnings }
}
