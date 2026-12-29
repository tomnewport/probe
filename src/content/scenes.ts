import type { ContentBundle, Scene } from './schema'

/** A scene in the bundle, with the record that carries it. */
export interface SceneRef {
  /** Id of the lesson, grammar pattern or conversation node the scene introduces. */
  ownerId: string
  /** Path of the scene in the bundle, for messages, e.g. `lessons.0.scene`. */
  path: string
  scene: Scene
}

type SceneOwners = Pick<ContentBundle, 'lessons' | 'grammar' | 'conversations'>

/** Every scene in the bundle: on lessons, grammar patterns and conversation nodes. */
export function bundleScenes(bundle: SceneOwners): SceneRef[] {
  const refs: SceneRef[] = []
  const collect = (kind: keyof SceneOwners) =>
    bundle[kind].forEach((record, i) => {
      if (record.scene) refs.push({ ownerId: record.id, path: `${kind}.${i}.scene`, scene: record.scene })
    })
  collect('lessons')
  collect('grammar')
  collect('conversations')
  return refs
}

/** The audio id of a scene line's generated clip: `tts.<owner id>.scene.<line number from 1>`. */
export const sceneLineAudioId = (ownerId: string, index: number) => `tts.${ownerId}.scene.${index + 1}`

/**
 * The audio id of a conversation model answer's generated clip:
 * `tts.<conversation id>.answer.<answer number from 1>`. The answer is spoken in the learner's voice.
 */
export const modelAnswerAudioId = (conversationId: string, index: number) => `tts.${conversationId}.answer.${index + 1}`

/** What follows an ordinal such as `3.`: a word in lower case, a month, or a noun counted in the theatre. */
const AFTER_ORDINAL =
  /^(?:\p{Ll}|Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember|Akt|Szene|Bild|Takt|Reihe|Stock)/u
const ABBREVIATION = /(?:^|[^\p{L}])(?:z|z\.\s?B|d|d\.\s?h|u|u\.\s?a|Dr|Nr|Str|ca|bzw)$/u

/**
 * A story paragraph's sentences, in order. A sentence ends at `.`, `!`, `?` or `…` (and any closing
 * quotation mark) before a space, but not after an ordinal or an abbreviation (`am 3. Mai`, `z. B.`).
 */
export function paragraphSentences(paragraph: string): string[] {
  const sentences: string[] = []
  let start = 0
  for (const match of paragraph.matchAll(/[.!?…]+[“”"»«)]*\s+/gu)) {
    const before = paragraph.slice(start, match.index)
    const after = paragraph.slice(match.index + match[0].length)
    if (/^\.\s/.test(match[0]) && ((/\d$/.test(before) && AFTER_ORDINAL.test(after)) || ABBREVIATION.test(before))) continue
    sentences.push(paragraph.slice(start, match.index + match[0].length).trim())
    start = match.index + match[0].length
  }
  const rest = paragraph.slice(start).trim()
  if (rest) sentences.push(rest)
  return sentences
}

/** Every sentence of a story, in order. */
export const storySentences = (story: { paragraphs: readonly string[] }): string[] => story.paragraphs.flatMap(paragraphSentences)

/** The audio id of a story sentence's generated clip: `tts.<story id>.sentence.<sentence number from 1>`. */
export const storySentenceAudioId = (storyId: string, index: number) => `tts.${storyId}.sentence.${index + 1}`

/** Returns a copy of `scene` with each line passed through `map`. */
export const mapSceneLines = (scene: Scene, map: (line: Scene['lines'][number], index: number) => Scene['lines'][number]): Scene => ({
  ...scene,
  lines: scene.lines.map(map),
})
