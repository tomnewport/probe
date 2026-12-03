import type { ContentBundle } from './schema'
import { bundleScenes } from './scenes'

/**
 * The named cast: who speaks each line of dialogue. The source of truth is the character
 * sheets in `docs/characters/<characterId>.md` (read at build time by `src/tts/cast.ts`).
 * This module has no Node dependencies, so the app and the build share one speaker mapping.
 */
export interface Voice {
  languageCode: string
  name: string
}

export interface Character {
  characterId: string
  /** Display name, from the sheet's `# ` heading, e.g. "Karl". Display only: never part of an audio key. */
  name: string
  /** Role at the theatre, e.g. "Pförtner", from the sheet's opening line. */
  role: string
  /** Speaker labels content may use for this character, compared with `normaliseSpeaker`. */
  speakerAliases: string[]
  voice: Voice
  /** Pose image names, e.g. `neutral`, `action`, `reward` for `docs/characters/<id>-<pose>.png`. */
  poses: string[]
}

export type Cast = readonly Character[]

/** Who speaks a record: an authored speaker label and/or an explicit cast character id. */
export interface SpeakerRef {
  speaker?: string
  characterId?: string
}

/** Case-, accent-form- and whitespace-insensitive form of a speaker label. */
export const normaliseSpeaker = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('de-DE')

/**
 * The one speaker → character mapping, used by the UI and the TTS generator. An explicit
 * `characterId` wins (and resolves to nothing if it isn't in the cast; the build rejects that);
 * otherwise a `speaker` label matching a character id or authored alias, ignoring case.
 */
export function resolveSpeaker<C extends Pick<Character, 'characterId' | 'speakerAliases'>>(
  cast: readonly C[],
  who: SpeakerRef,
): C | undefined {
  if (who.characterId !== undefined) return cast.find((c) => c.characterId === who.characterId)
  if (who.speaker === undefined) return undefined
  const key = normaliseSpeaker(who.speaker)
  return cast.find((c) => c.characterId === key || c.speakerAliases.some((a) => normaliseSpeaker(a) === key))
}

/** The speaker as dialogue shows it: "Karl · Pförtner" for a cast character, otherwise the label as authored. */
export function speakerLabel(cast: Cast, who: SpeakerRef): string {
  const c = resolveSpeaker(cast, who)
  return c ? `${c.name} · ${c.role}` : (who.speaker ?? '')
}

/** Every record in the bundle that names a speaker or character (dialogue, audio, track casts), with its path for messages. */
function dialogueRefs(bundle: ContentBundle): (SpeakerRef & { path: string })[] {
  return [
    ...bundle.conversations.map((c, i) => ({ path: `conversations.${i}`, speaker: c.speaker, characterId: c.characterId })),
    ...bundle.lines.map((l, i) => ({ path: `lines.${i}`, speaker: l.speaker, characterId: l.characterId })),
    ...bundle.audio.map((a, i) => ({ path: `audio.${i}`, characterId: a.characterId })),
    ...bundle.tracks.flatMap((t, i) => (t.cast ?? []).map((characterId, j) => ({ path: `tracks.${i}.cast.${j}`, characterId }))),
  ]
}

/**
 * Checks the bundle's speakers against the cast. An unknown `characterId` is an error. A
 * `speaker` label with no cast match (e.g. "KBB") is only a warning: it is shown as authored
 * and keeps a fallback voice.
 */
export function checkSpeakers(bundle: ContentBundle, cast: Cast): { errors: string[]; warnings: string[] } {
  const errors: string[] = []
  // Scene characters must be in the cast, in a pose their sheet has.
  for (const { path, scene } of bundleScenes(bundle)) {
    scene.characters.forEach(({ characterId, pose }, i) => {
      const c = resolveSpeaker(cast, { characterId })
      if (!c) errors.push(`${path}.characters.${i}.characterId: "${characterId}" is not in the cast (docs/characters)`)
      else if (!c.poses.includes(pose)) errors.push(`${path}.characters.${i}.pose: ${c.name} has no "${pose}" pose (docs/characters/${characterId}-${pose}.png)`)
    })
  }
  const unmapped = new Map<string, { label: string; paths: string[] }>()
  for (const ref of dialogueRefs(bundle)) {
    if (ref.characterId !== undefined) {
      if (!resolveSpeaker(cast, ref)) errors.push(`${ref.path}.characterId: "${ref.characterId}" is not in the cast (docs/characters)`)
      continue
    }
    if (ref.speaker === undefined || resolveSpeaker(cast, ref)) continue
    const key = normaliseSpeaker(ref.speaker)
    const entry = unmapped.get(key) ?? { label: ref.speaker, paths: [] }
    entry.paths.push(ref.path)
    unmapped.set(key, entry)
  }
  const warnings = [...unmapped.values()].map(
    ({ label, paths }) => `speaker "${label}" matches no cast alias and keeps the fallback voice (${paths.join(', ')})`,
  )
  return { errors, warnings }
}
