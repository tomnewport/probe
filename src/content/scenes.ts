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

/** Returns a copy of `scene` with each line passed through `map`. */
export const mapSceneLines = (scene: Scene, map: (line: Scene['lines'][number], index: number) => Scene['lines'][number]): Scene => ({
  ...scene,
  lines: scene.lines.map(map),
})
