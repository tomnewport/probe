/**
 * Web copies of the character reactions and reward scenes (#116). The review masters in
 * `docs/animations/candidates/` are never served: `npm run media` reads
 * `docs/animations/runtime-selection.json`, writes the web copies to `public/media/` with a
 * content hash in each filename, and writes the media manifest (`src/media/manifest.json`), which
 * is bundled with the app and so precached with it. This module has no Node dependencies, so the
 * generator, the build check and the app share it.
 */

/** Folder under `public/` (and the app base) that holds the web copies. */
export const MEDIA_DIR = 'media'

/** Cache Storage name for reactions and scenes (cache first, filled on demand). */
export const MEDIA_CACHE = 'probe-media'

/** About how many assets the media cache keeps before dropping the oldest. */
export const MEDIA_CACHE_ENTRIES = 100

/** Reaction sprite sheet: 12 frames at 12 fps, 192 px per frame, in a 4×3 grid. */
export const REACTION_FRAMES = 12
export const REACTION_FPS = 12
export const REACTION_FRAME_SIZE = 192
export const REACTION_COLUMNS = 4
export const REACTION_ROWS = 3

/** Scene web copy: silent H.264, 960×540. */
export const SCENE_WIDTH = 960
export const SCENE_HEIGHT = 540

/** Size budgets, in bytes (1 KB = 1000 bytes). */
export const SPRITE_BUDGET = 90_000
export const REACTION_POSTER_BUDGET = 15_000
export const SCENE_VIDEO_BUDGET = 300_000
export const SCENE_POSTER_BUDGET = 60_000

export const REACTION_INTENTS = ['approval', 'disapproval', 'time_ticking', 'teaching', 'signature'] as const
export type ReactionIntent = (typeof REACTION_INTENTS)[number]

export const SCENE_MOODS = ['triumphant', 'comedic'] as const
export type SceneMood = (typeof SCENE_MOODS)[number]

/** `docs/animations/runtime-selection.json`: which candidates the app may use. */
export interface RuntimeSelection {
  fallbackScene: string
  reactions: { id: string; characterId: string; intent: string; loop: boolean; source: string }[]
  scenes: { id: string; mood: string; characters: string[]; source: string }[]
}

interface MediaEntryBase {
  id: string
  /** Plays in a loop (reactions such as `teaching`) or once, holding the last frame. */
  loop: boolean
  frameCount: number
  fps: number
  /** URLs relative to the app base, e.g. `media/reaction-karl-teaching-001.1a2b3c4d.webp`. */
  src: string
  poster: string
  alt: string
}

export interface ReactionEntry extends MediaEntryBase {
  family: 'reaction'
  characterId: string
  intent: ReactionIntent
  /** Sprite sheet layout: frames run left to right, then top to bottom. */
  sprite: { columns: number; rows: number; frameSize: number }
}

export interface SceneEntry extends MediaEntryBase {
  family: 'scene'
  characterIds: string[]
  mood: SceneMood
  width: number
  height: number
}

export type MediaEntry = ReactionEntry | SceneEntry

/** `src/media/manifest.json`, written by `npm run media`. */
export interface MediaManifest {
  /** The scene that is precached and played when the chosen one isn't available offline. */
  fallbackScene: string
  entries: MediaEntry[]
}

/** A selected asset before its web copies exist: everything but `src` and `poster`, plus its master. */
export type PlannedMedia = (Omit<ReactionEntry, 'src' | 'poster'> | Omit<SceneEntry, 'src' | 'poster'>) & {
  /** Master file, relative to the repository root. */
  source: string
}

/** Where a master's metadata lives: next to it, with a `.json` extension. */
export const metadataPath = (source: string) => source.replace(/\.[^./]+$/, '.json')

/** One cast member, as far as media needs: id and display name. */
export interface MediaCastMember {
  characterId: string
  name: string
}

type Meta = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

/**
 * Checks the selection against the candidates' metadata and the cast (#107), and plans one
 * manifest entry per selected asset. Character ids, intent or mood, loop, frame count, fps and
 * alt text come from each master's metadata (`readMetadata(<master>.json)`, undefined if there is
 * none). Every problem is reported: a selected id with no metadata, metadata for a different id,
 * a character id not in the cast, a fallback scene that isn't selected.
 */
export function planMedia(
  selection: RuntimeSelection,
  readMetadata: (path: string) => unknown,
  cast: readonly MediaCastMember[],
): { items: PlannedMedia[]; errors: string[] } {
  const errors: string[] = []
  const items: PlannedMedia[] = []
  const names = new Map(cast.map((c) => [c.characterId, c.name]))
  const seen = new Set<string>()

  const load = (id: string, source: string): Meta | undefined => {
    if (seen.has(id)) errors.push(`${id}: selected more than once`)
    seen.add(id)
    const meta = readMetadata(metadataPath(source))
    if (!meta || typeof meta !== 'object') {
      errors.push(`${id}: no metadata (${metadataPath(source)})`)
      return undefined
    }
    if ((meta as Meta).id !== id) {
      errors.push(`${id}: ${metadataPath(source)} describes "${String((meta as Meta).id)}"`)
      return undefined
    }
    return meta as Meta
  }
  const checkCast = (id: string, characterId: string) => {
    if (names.has(characterId)) return true
    errors.push(`${id}: characterId "${characterId}" is not in the cast (docs/characters)`)
    return false
  }

  for (const r of selection.reactions) {
    const meta = load(r.id, r.source)
    if (!meta) continue
    const characterId = str(meta.characterId)
    const intent = str(meta.intent)
    if (!characterId) {
      errors.push(`${r.id}: metadata has no characterId`)
      continue
    }
    if (!checkCast(r.id, characterId)) continue
    if (!REACTION_INTENTS.includes(intent as ReactionIntent)) {
      errors.push(`${r.id}: unknown intent "${intent}"`)
      continue
    }
    if (characterId !== r.characterId || intent !== r.intent) {
      errors.push(`${r.id}: runtime-selection.json says ${r.characterId}/${r.intent}, metadata says ${characterId}/${intent}`)
      continue
    }
    const name = names.get(characterId)!
    const action = str(meta.observedAction) ?? str(meta.action)
    items.push({
      id: r.id,
      family: 'reaction',
      characterId,
      intent: intent as ReactionIntent,
      loop: meta.loop === true,
      frameCount: REACTION_FRAMES,
      fps: REACTION_FPS,
      sprite: { columns: REACTION_COLUMNS, rows: REACTION_ROWS, frameSize: REACTION_FRAME_SIZE },
      alt: action ? `${name}: ${action}` : name,
      source: r.source,
    })
  }

  for (const s of selection.scenes) {
    const meta = load(s.id, s.source)
    if (!meta) continue
    const characterIds = Array.isArray(meta.characters)
      ? meta.characters.map((c) => str((c as Meta | undefined)?.characterId)).filter((c): c is string => c !== undefined)
      : []
    if (!characterIds.length) {
      errors.push(`${s.id}: metadata lists no characters`)
      continue
    }
    if (!characterIds.every((c) => checkCast(s.id, c))) continue
    const mood = str(meta.mood)
    if (!SCENE_MOODS.includes(mood as SceneMood)) {
      errors.push(`${s.id}: unknown mood "${mood}"`)
      continue
    }
    if (mood !== s.mood || characterIds.join() !== s.characters.join()) {
      errors.push(`${s.id}: runtime-selection.json and the metadata disagree on mood or characters`)
      continue
    }
    const frameCount = num(meta.frameCount)
    const fps = num(meta.fps)
    if (!frameCount || !fps) {
      errors.push(`${s.id}: metadata has no frameCount or fps`)
      continue
    }
    const title = str(meta.title)
    const action = str(meta.observedAction) ?? str(meta.action)
    const who = characterIds.map((c) => names.get(c)!).join(' and ')
    items.push({
      id: s.id,
      family: 'scene',
      characterIds,
      mood: mood as SceneMood,
      loop: false,
      frameCount,
      fps,
      width: SCENE_WIDTH,
      height: SCENE_HEIGHT,
      alt: [title ?? who, action].filter(Boolean).join(': '),
      source: s.source,
    })
  }

  if (!selection.scenes.some((s) => s.id === selection.fallbackScene)) {
    errors.push(`fallbackScene "${selection.fallbackScene}" is not a selected scene`)
  }
  return { items, errors }
}

/**
 * Checks the committed manifest against the plan (so an edited selection without `npm run media`
 * is caught) and that every file it names exists in `public/`. Returns the problems found.
 */
export function checkManifest(
  manifest: MediaManifest,
  selection: RuntimeSelection,
  items: readonly PlannedMedia[],
  publicFileExists: (path: string) => boolean,
): string[] {
  const errors: string[] = []
  const stale = 'run `npm run media` and commit the output'
  if (manifest.fallbackScene !== selection.fallbackScene) errors.push(`media manifest: fallbackScene is out of date; ${stale}`)
  const byId = new Map(manifest.entries.map((e) => [e.id, e]))
  for (const item of items) {
    const entry = byId.get(item.id)
    if (!entry) {
      errors.push(`media manifest: ${item.id} is missing; ${stale}`)
      continue
    }
    const { source: _source, ...expected } = item
    const { src: _src, poster: _poster, ...actual } = entry
    if (JSON.stringify(sortKeys(actual)) !== JSON.stringify(sortKeys(expected))) {
      errors.push(`media manifest: ${item.id} is out of date; ${stale}`)
    }
    for (const path of [entry.src, entry.poster]) {
      if (!path.startsWith(`${MEDIA_DIR}/`) || !publicFileExists(path)) errors.push(`media manifest: ${item.id}: public/${path} is missing; ${stale}`)
    }
  }
  const planned = new Set(items.map((i) => i.id))
  for (const e of manifest.entries) if (!planned.has(e.id)) errors.push(`media manifest: ${e.id} is no longer selected; ${stale}`)
  return errors
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sortKeys(x)]))
  return v
}
