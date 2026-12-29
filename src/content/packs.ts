import type { AudioClip, ContentBundle, Scene } from './schema'
import { mapSceneLines, modelAnswerAudioId, storySentenceAudioId, storySentences } from './scenes'

/**
 * Audio packs: one per track (module), so learners download only the audio they need.
 * The build writes a `content/packs.json` manifest of this shape next to the content
 * bundle; both are precached by the service worker, the audio itself is not.
 */
export interface PackFile {
  /** URL relative to the app base, e.g. `content/audio/vocab/pfoertner.mp3`. */
  url: string
  bytes: number
  /** Generated speech, a recording, or synthesised score playback. */
  source: AudioClip['source']
}

export interface AudioPack {
  /** The track id. */
  id: string
  title: string
  /** Total download size in bytes. */
  bytes: number
  files: PackFile[]
}

export interface PackManifest {
  contentVersion: number
  packs: AudioPack[]
}

/** Where a content file is served from, relative to the app base. */
export const contentUrl = (file: string) => `content/${file.replace(/^\/+/, '')}`

/**
 * Audio ids used by a track, in lesson order, without duplicates. A score item also
 * brings in the clips of the vocab and usage records its markings link to.
 */
export function trackAudioIds(bundle: ContentBundle, trackId: string): string[] {
  const track = bundle.tracks.find((t) => t.id === trackId)
  if (!track) return []
  type Item = {
    audioId?: string
    examples?: { audioId?: string }[]
    markings?: { vocabId: string; usageId: string }[]
    scene?: Scene
    modelAnswers?: string[]
    paragraphs?: string[]
  }
  const byId = new Map<string, Item>()
  for (const records of [bundle.vocab, bundle.grammar, bundle.conversations, bundle.stories, bundle.scores]) {
    for (const r of records) byId.set(r.id, r)
  }
  const lessons = new Map(bundle.lessons.map((l) => [l.id, l]))
  const clipIds = new Set(bundle.audio.map((a) => a.id))
  const ids = new Set<string>()
  const addScene = (scene: Scene | undefined) => {
    for (const line of scene?.lines ?? []) if (line.audioId) ids.add(line.audioId)
  }
  const add = (itemId: string) => {
    const item = byId.get(itemId)
    if (!item) return
    addScene(item.scene)
    if (item.audioId) ids.add(item.audioId)
    for (const e of item.examples ?? []) if (e.audioId) ids.add(e.audioId)
    // A conversation's model answers have generated clips under derived ids, once generated.
    item.modelAnswers?.forEach((_, i) => {
      if (clipIds.has(modelAnswerAudioId(itemId, i))) ids.add(modelAnswerAudioId(itemId, i))
    })
    // So have a story's sentences.
    if (item.paragraphs) {
      storySentences({ paragraphs: item.paragraphs }).forEach((_, i) => {
        if (clipIds.has(storySentenceAudioId(itemId, i))) ids.add(storySentenceAudioId(itemId, i))
      })
    }
    // A score's tappable markings open vocab cards that play their own clips.
    for (const m of item.markings ?? []) {
      add(m.vocabId)
      add(m.usageId)
    }
  }
  for (const lessonId of track.lessonIds) {
    const lesson = lessons.get(lessonId)
    addScene(lesson?.scene)
    for (const itemId of lesson?.itemIds ?? []) add(itemId)
  }
  return [...ids]
}

/**
 * Builds the pack manifest. `sizeOf` returns a file's size in bytes, or `undefined`
 * when the file doesn't exist; missing files are left out of the pack and reported.
 */
export function buildPackManifest(
  bundle: ContentBundle,
  sizeOf: (file: string) => number | undefined,
): { manifest: PackManifest; missing: string[] } {
  const audio = new Map(bundle.audio.map((a) => [a.id, a]))
  const missing = new Set<string>()
  const packs = bundle.tracks.map((track): AudioPack => {
    const files: PackFile[] = []
    const seen = new Set<string>()
    for (const id of trackAudioIds(bundle, track.id)) {
      const clip = audio.get(id)
      if (!clip || seen.has(clip.file)) continue
      seen.add(clip.file)
      const bytes = sizeOf(clip.file)
      if (bytes === undefined) missing.add(clip.file)
      else files.push({ url: contentUrl(clip.file), bytes, source: clip.source })
    }
    return { id: track.id, title: track.title, bytes: files.reduce((n, f) => n + f.bytes, 0), files }
  })
  return { manifest: { contentVersion: bundle.version, packs }, missing: [...missing] }
}

/**
 * The bundle with only the audio clips that `available` says are in the build: the other
 * clips are removed, and every `audioId` pointing at one is cleared. The app then speaks
 * those items with speech synthesis instead of requesting a file that was never emitted,
 * which would fail (and log a console error) online and offline alike.
 */
export function withAvailableAudio(bundle: ContentBundle, available: (file: string) => boolean): ContentBundle {
  const audio = bundle.audio.filter((clip) => available(clip.file))
  const kept = new Set(audio.map((clip) => clip.id))
  if (kept.size === bundle.audio.length) return bundle
  const clear = <T extends { audioId?: string }>(record: T): T => {
    if (record.audioId === undefined || kept.has(record.audioId)) return record
    const { audioId: _dropped, ...rest } = record
    return rest as T
  }
  const clearScene = <T extends { scene?: Scene }>(record: T): T => (record.scene ? { ...record, scene: mapSceneLines(record.scene, clear) } : record)
  return {
    ...bundle,
    audio,
    lessons: bundle.lessons.map(clearScene),
    vocab: bundle.vocab.map(clear),
    grammar: bundle.grammar.map((g) => clearScene({ ...g, examples: g.examples.map(clear) })),
    conversations: bundle.conversations.map((c) => clearScene(clear(c))),
    stories: bundle.stories.map(clear),
    scores: bundle.scores.map(clear),
    lines: bundle.lines.map(clear),
  }
}
