import { createHash } from 'node:crypto'
import type { AudioClip, ContentBundle } from '../content/schema'
import { germanForm } from '../learn/german-form'
import { findCharacter, normaliseSpeaker, type Cast, type Voice } from './cast'

/** Folder (relative to the content root) for generated clips and their manifest. Owned by the `tts` workflow. */
export const TTS_DIR = 'tts'
export const TTS_MANIFEST = `${TTS_DIR}/manifest.json`

/**
 * Voices for narration and for speakers with no cast match (verified in the CI preflight).
 * A speaker keeps one of them, chosen from its label; narration picks one from the item id.
 */
export const FALLBACK_VOICES: readonly Voice[] = [
  { languageCode: 'de-DE', name: 'de-DE-Neural2-G' },
  { languageCode: 'de-DE', name: 'de-DE-Neural2-H' },
]

/**
 * Synthesis and encoding settings. Part of every clip's cache key, so changing any of them
 * regenerates every clip. Plain-text input at the voice's native pace and pitch; Google
 * returns LINEAR16, which ffmpeg loudness-normalises and encodes as mono MP3.
 */
export const SYNTHESIS = {
  input: 'text',
  audioEncoding: 'LINEAR16',
  encoder: { codec: 'mp3', channels: 1, sampleRate: 24000, bitrate: '48k', loudnorm: 'I=-16:TP=-2:LRA=11' },
} as const

/** One clip the content needs. `target` names what it's for: `audio:<id>`, `conversation:<id>`, `line:<id>`, `story:<id>` or `vocab:<id>`. */
export interface ClipRequest {
  target: string
  /** The audio record id the clip plays as: the authored record, or `tts.<record id>` for derived clips. */
  audioId: string
  text: string
  voice: Voice
  /** The cast character whose voice this is, if any. */
  characterId?: string
  key: string
  /** Path relative to the content root, named by the key. */
  file: string
}

export interface ClipPlan {
  clips: ClipRequest[]
  /** Authored `tts` audio records with nothing to say (no transcript and no referencing text). */
  skipped: string[]
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

/** Spoken text as it is sent: NFC, trimmed. */
const spoken = (text: string) => text.normalize('NFC').trim()

/** Cache key: the exact spoken text, resolved voice and synthesis/encoding settings. Nothing else. */
export function clipKey(text: string, voice: Voice): string {
  return sha256(JSON.stringify({ text: spoken(text), voice: { languageCode: voice.languageCode, name: voice.name }, settings: SYNTHESIS }))
}

export const clipFile = (key: string) => `${TTS_DIR}/${key.slice(0, 32)}.mp3`

const fallback = (seed: string) => FALLBACK_VOICES[parseInt(sha256(seed).slice(0, 8), 16) % FALLBACK_VOICES.length]

/**
 * Picks the voice. An explicit character id must be in the cast; otherwise a speaker label
 * that matches a cast id or alias gets that character's voice. Unmatched speakers keep a
 * fallback voice chosen from their label; narration (no speaker) picks one from `seed`.
 */
export function resolveVoice(
  cast: Cast,
  who: { characterId?: string; speaker?: string },
  seed: string,
): { voice: Voice; characterId?: string } {
  if (who.characterId !== undefined) {
    const c = cast.find((m) => m.characterId === who.characterId)
    if (!c) throw new Error(`characterId "${who.characterId}" is not in the cast (docs/characters)`)
    return { voice: c.voice, characterId: c.characterId }
  }
  if (who.speaker !== undefined) {
    const c = findCharacter(cast, who.speaker)
    if (c) return { voice: c.voice, characterId: c.characterId }
    return { voice: fallback(`speaker:${normaliseSpeaker(who.speaker)}`) }
  }
  return { voice: fallback(`item:${seed}`) }
}

const storyText = (paragraphs: string[]) => paragraphs.join('\n\n')

/**
 * Works out every generated clip the content needs:
 * - each authored `tts` audio record, speaking its transcript (or, without one, the text of
 *   the conversation node, spoken line, story or vocab item that uses it);
 * - each conversation node's prompt, each spoken line, each story and each vocab item (spoken
 *   as `germanForm`, the text the listening drill shows) that has no audio yet.
 * Records using `recorded` audio get nothing: native recordings always take precedence.
 */
export function planClips(bundle: ContentBundle, cast: Cast): ClipPlan {
  const clips: ClipRequest[] = []
  const skipped: string[] = []
  const ids = new Set<string>()
  for (const kind of Object.values(bundle)) if (Array.isArray(kind)) for (const r of kind) ids.add(r.id)

  const add = (target: string, audioId: string, text: string, who: { characterId?: string; speaker?: string }, seed: string) => {
    let resolved
    try {
      resolved = resolveVoice(cast, who, seed)
    } catch (e) {
      throw new Error(`${target}: ${(e as Error).message}`)
    }
    const key = clipKey(text, resolved.voice)
    clips.push({ target, audioId, text: spoken(text), ...resolved, key, file: clipFile(key) })
  }
  const derivedId = (id: string) => {
    const audioId = `tts.${id}`
    if (ids.has(audioId)) throw new Error(`"${audioId}" is reserved for the generated clip of "${id}"`)
    return audioId
  }

  for (const clip of bundle.audio) {
    if (clip.source !== 'tts') continue
    const conversation = bundle.conversations.find((c) => c.audioId === clip.id)
    const line = bundle.lines.find((l) => l.audioId === clip.id)
    const story = bundle.stories.find((s) => s.audioId === clip.id)
    const vocab = bundle.vocab.find((v) => v.audioId === clip.id)
    const text = clip.transcript ?? conversation?.prompt ?? line?.de ?? (story && storyText(story.paragraphs)) ?? (vocab && germanForm(vocab))
    if (!text) {
      skipped.push(clip.id)
      continue
    }
    const who = clip.characterId
      ? { characterId: clip.characterId }
      : conversation
        ? { characterId: conversation.characterId, speaker: conversation.speaker }
        : line
          ? { characterId: line.characterId, speaker: line.speaker }
          : {}
    add(`audio:${clip.id}`, clip.id, text, who, clip.id)
  }
  for (const c of bundle.conversations) {
    if (c.audioId !== undefined) continue
    add(`conversation:${c.id}`, derivedId(c.id), c.prompt, { characterId: c.characterId, speaker: c.speaker }, c.id)
  }
  for (const l of bundle.lines) {
    if (l.audioId !== undefined) continue
    add(`line:${l.id}`, derivedId(l.id), l.de, { characterId: l.characterId, speaker: l.speaker }, l.id)
  }
  for (const s of bundle.stories) {
    if (s.audioId !== undefined) continue
    add(`story:${s.id}`, derivedId(s.id), storyText(s.paragraphs), {}, s.id)
  }
  for (const v of bundle.vocab) {
    if (v.audioId !== undefined) continue
    add(`vocab:${v.id}`, derivedId(v.id), germanForm(v), {}, v.id)
  }
  return { clips, skipped }
}

/**
 * The bundle as the app sees it: generated clips that exist (`exists(file)`) are attached to
 * their records, as `tts` audio. Clips not generated yet are left out, so the app falls back
 * to the browser's speech synthesis; authored `recorded` audio is never replaced.
 */
export function applyGeneratedAudio(
  bundle: ContentBundle,
  plan: ClipPlan,
  exists: (file: string) => boolean,
): ContentBundle {
  const audio: AudioClip[] = bundle.audio.map((a) => ({ ...a }))
  const conversations = bundle.conversations.map((c) => ({ ...c }))
  const lines = bundle.lines.map((l) => ({ ...l }))
  const stories = bundle.stories.map((s) => ({ ...s }))
  const vocab = bundle.vocab.map((v) => ({ ...v }))
  for (const clip of plan.clips) {
    if (!exists(clip.file)) continue
    const [kind, id] = [clip.target.slice(0, clip.target.indexOf(':')), clip.target.slice(clip.target.indexOf(':') + 1)]
    if (kind === 'audio') {
      const record = audio.find((a) => a.id === id)
      if (record?.source === 'tts') record.file = clip.file
      continue
    }
    const records: { id: string; audioId?: string }[] = kind === 'conversation' ? conversations : kind === 'line' ? lines : kind === 'story' ? stories : kind === 'vocab' ? vocab : []
    const record = records.find((r) => r.id === id)
    if (!record || record.audioId !== undefined) continue
    record.audioId = clip.audioId
    audio.push({ id: clip.audioId, file: clip.file, source: 'tts', transcript: clip.text })
  }
  return { ...bundle, audio, vocab, conversations, lines, stories }
}

/** The reviewable record of generated clips, written to `content/tts/manifest.json`. */
export interface GeneratedManifest {
  settings: typeof SYNTHESIS
  clips: { target: string; file: string; key: string; voice: string; languageCode: string; characterId?: string; text: string }[]
}

export function generatedManifest(plan: ClipPlan): GeneratedManifest {
  const clips = [...plan.clips]
    .sort((a, b) => (a.target < b.target ? -1 : a.target > b.target ? 1 : 0))
    .map((c) => ({
      target: c.target,
      file: c.file,
      key: c.key,
      voice: c.voice.name,
      languageCode: c.voice.languageCode,
      ...(c.characterId ? { characterId: c.characterId } : {}),
      text: c.text,
    }))
  return { settings: SYNTHESIS, clips }
}
