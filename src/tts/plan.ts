import { createHash } from 'node:crypto'
import type { AudioClip, ContentBundle, Scene } from '../content/schema'
import { spokenForm } from '../learn/german-form'
import { bundleScenes, mapSceneLines, modelAnswerAudioId, sceneLineAudioId, storySentenceAudioId, storySentences } from '../content/scenes'
import { normaliseSpeaker, resolveSpeaker, type Cast, type Voice } from './cast'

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
 * The learner's voice (Frau Neumann, a soprano), for conversation model answers. Distinct from
 * every cast voice, so the two sides of a conversation never sound alike.
 */
export const LEARNER_VOICE: Voice = { languageCode: 'de-DE', name: 'de-DE-Chirp3-HD-Despina' }

/**
 * Voices for recurring conversation speakers who have no character sheet, keyed by speaker
 * label (compared like cast aliases), chosen to fit the role: the KBB office and the
 * Gewandmeisterin are women, the Maskenbildner and the Kantine man are men. Without this they
 * would get a fallback voice picked by hash, whatever the role's gender.
 */
export const ROLE_VOICES: Readonly<Record<string, Voice>> = {
  KBB: { languageCode: 'de-DE', name: 'de-DE-Chirp3-HD-Callirrhoe' },
  Gewandmeisterin: { languageCode: 'de-DE', name: 'de-DE-Chirp3-HD-Vindemiatrix' },
  Maskenbildner: { languageCode: 'de-DE', name: 'de-DE-Chirp3-HD-Charon' },
  Kantine: { languageCode: 'de-DE', name: 'de-DE-Chirp3-HD-Schedar' },
}

/** Voices no cast member may take: narration, the learner and the uncast roles. */
export const RESERVED_VOICES: readonly string[] = [...FALLBACK_VOICES, LEARNER_VOICE, ...Object.values(ROLE_VOICES)].map((v) => v.name)

const roleVoices = new Map(Object.entries(ROLE_VOICES).map(([label, voice]) => [normaliseSpeaker(label), voice]))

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

/**
 * One clip the content needs. `target` names what it's for: `audio:<id>`, `conversation:<id>`,
 * `line:<id>`, `story:<id>`, `vocab:<id>`, `scene:<owner id>:<line index>` (a scene line, counted from 0)
 * `answer:<conversation id>:<answer index>` (a model answer, counted from 0) or
 * `sentence:<story id>:<sentence index>` (one sentence of a story, counted from 0).
 */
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
 * Picks the voice for the character `resolveSpeaker` finds. An explicit character id must be
 * in the cast; otherwise a speaker label that matches a cast id or alias gets that character's voice. Unmatched speakers keep a
 * role voice (`ROLE_VOICES`) or a fallback voice chosen from their label; narration (no speaker) picks one from `seed`.
 */
export function resolveVoice(
  cast: Cast,
  who: { characterId?: string; speaker?: string },
  seed: string,
): { voice: Voice; characterId?: string } {
  const c = resolveSpeaker(cast, who)
  if (c) return { voice: c.voice, characterId: c.characterId }
  if (who.characterId !== undefined) throw new Error(`characterId "${who.characterId}" is not in the cast (docs/characters)`)
  if (who.speaker !== undefined) {
    const label = normaliseSpeaker(who.speaker)
    return { voice: roleVoices.get(label) ?? fallback(`speaker:${label}`) }
  }
  return { voice: fallback(`item:${seed}`) }
}

const storyText = (paragraphs: string[]) => paragraphs.join('\n\n')

/**
 * Works out every generated clip the content needs:
 * - each authored `tts` audio record, speaking its transcript (or, without one, the text of
 *   the conversation node, spoken line, story or vocab item that uses it);
 * - each conversation node's prompt, each spoken line, each scene line (in its character's
 *   voice), each story and each vocab item (spoken as `spokenForm`) that has no audio yet;
 * - each conversation model answer, in the learner's voice (`LEARNER_VOICE`);
 * - each sentence of a story, in the story's voice, so it can be played on its own (#241).
 * Records using `recorded` audio get nothing: native recordings always take precedence.
 */
export function planClips(bundle: ContentBundle, cast: Cast): ClipPlan {
  const clips: ClipRequest[] = []
  const skipped: string[] = []
  const ids = new Set<string>()
  for (const kind of Object.values(bundle)) if (Array.isArray(kind)) for (const r of kind) ids.add(r.id)

  const add = (target: string, audioId: string, text: string, who: { characterId?: string; speaker?: string } | Voice, seed: string) => {
    let resolved: { voice: Voice; characterId?: string }
    try {
      resolved = 'name' in who ? { voice: who } : resolveVoice(cast, who, seed)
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

  const scenes = bundleScenes(bundle)
  const sceneLines = scenes.flatMap(({ ownerId, scene }) => scene.lines.map((line, index) => ({ ownerId, index, line })))
  for (const clip of bundle.audio) {
    if (clip.source !== 'tts') continue
    const conversation = bundle.conversations.find((c) => c.audioId === clip.id)
    const line = bundle.lines.find((l) => l.audioId === clip.id)
    const story = bundle.stories.find((s) => s.audioId === clip.id)
    const vocab = bundle.vocab.find((v) => v.audioId === clip.id)
    const sceneLine = sceneLines.find((s) => s.line.audioId === clip.id)?.line
    const text =
      clip.transcript ?? conversation?.prompt ?? line?.de ?? sceneLine?.de ?? (story && storyText(story.paragraphs)) ?? (vocab && spokenForm(vocab))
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
          : sceneLine
            ? { characterId: sceneLine.characterId }
            : {}
    add(`audio:${clip.id}`, clip.id, text, who, clip.id)
  }
  for (const c of bundle.conversations) {
    if (c.audioId !== undefined) continue
    add(`conversation:${c.id}`, derivedId(c.id), c.prompt, { characterId: c.characterId, speaker: c.speaker }, c.id)
  }
  for (const c of bundle.conversations) {
    c.modelAnswers.forEach((answer, index) => {
      const audioId = modelAnswerAudioId(c.id, index)
      if (ids.has(audioId)) throw new Error(`"${audioId}" is reserved for the generated clip of model answer ${index + 1} of "${c.id}"`)
      add(`answer:${c.id}:${index}`, audioId, answer, LEARNER_VOICE, `${c.id}:${index}`)
    })
  }
  for (const l of bundle.lines) {
    if (l.audioId !== undefined) continue
    add(`line:${l.id}`, derivedId(l.id), l.de, { characterId: l.characterId, speaker: l.speaker }, l.id)
  }
  for (const { ownerId, index, line } of sceneLines) {
    if (line.audioId !== undefined) continue
    const audioId = sceneLineAudioId(ownerId, index)
    if (ids.has(audioId)) throw new Error(`"${audioId}" is reserved for the generated clip of line ${index + 1} of the scene in "${ownerId}"`)
    add(`scene:${ownerId}:${index}`, audioId, line.de, { characterId: line.characterId }, `${ownerId}:${index}`)
  }
  for (const s of bundle.stories) {
    if (s.audioId !== undefined) continue
    add(`story:${s.id}`, derivedId(s.id), storyText(s.paragraphs), {}, s.id)
  }
  for (const s of bundle.stories) {
    const clip = bundle.audio.find((a) => a.id === s.audioId)
    const who = clip?.characterId ? { characterId: clip.characterId } : {}
    storySentences(s).forEach((sentence, index) => {
      const audioId = storySentenceAudioId(s.id, index)
      if (ids.has(audioId)) throw new Error(`"${audioId}" is reserved for the generated clip of sentence ${index + 1} of "${s.id}"`)
      // The same seed as the whole story's clip, so a narrated story keeps one voice.
      add(`sentence:${s.id}:${index}`, audioId, sentence, who, s.audioId ?? s.id)
    })
  }
  for (const v of bundle.vocab) {
    if (v.audioId !== undefined) continue
    add(`vocab:${v.id}`, derivedId(v.id), spokenForm(v), {}, v.id)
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
  // Scenes are copied line by line, so a generated clip can be attached to one line.
  const copyScene = <T extends { scene?: Scene }>(r: T): T => (r.scene ? { ...r, scene: mapSceneLines(r.scene, (l) => ({ ...l })) } : r)
  const lessons = bundle.lessons.map(copyScene)
  const grammar = bundle.grammar.map(copyScene)
  conversations.forEach((c, i) => (conversations[i] = copyScene(c)))
  const sceneOwners = new Map<string, { scene?: Scene }>([...lessons, ...grammar, ...conversations].map((r) => [r.id, r]))
  for (const clip of plan.clips) {
    if (!exists(clip.file)) continue
    const [kind, id] = [clip.target.slice(0, clip.target.indexOf(':')), clip.target.slice(clip.target.indexOf(':') + 1)]
    if (kind === 'scene') {
      const at = id.lastIndexOf(':')
      const line = sceneOwners.get(id.slice(0, at))?.scene?.lines[Number(id.slice(at + 1))]
      if (!line || line.audioId !== undefined) continue
      line.audioId = clip.audioId
      audio.push({ id: clip.audioId, file: clip.file, source: 'tts', transcript: clip.text })
      continue
    }
    if (kind === 'answer' || kind === 'sentence') {
      // These have no audioId field: the app looks them up by `modelAnswerAudioId` and `storySentenceAudioId`.
      audio.push({ id: clip.audioId, file: clip.file, source: 'tts', transcript: clip.text })
      continue
    }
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
  return { ...bundle, audio, lessons, grammar, vocab, conversations, lines, stories }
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
