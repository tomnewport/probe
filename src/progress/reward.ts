/**
 * The checkpoint's character reward (#109): one three-second reward scene from #116, chosen for
 * how the lesson went, in a full-width 16:9 card. It never holds anything up: the card is added
 * at once and filled when the scene resolves, and a tap skips it.
 *
 * Fallbacks, in order: the chosen scene (from the cache, or streamed online); the precached
 * fallback scene; one character's `reward` still (#108) with a short CSS motion; nothing, so the
 * checkpoint looks as it did before.
 */
import type { SpokenLine } from '../content/schema'
import type { MediaManifest, SceneEntry, SceneMood } from '../media/manifest'
import { mediaManifest, resolveMedia, type ResolvedMedia } from '../media/media'

/** A lesson with at least this share of cards right first time gets a `triumphant` scene; otherwise `comedic`. */
export const GOOD_LESSON_RATE = 0.8

/**
 * The share of a lesson's cards answered right on their first attempt, or null when nothing was
 * answered. Requeued cards count once, by their first answer.
 */
export function firstTimeRate(attempts: readonly { cardId: string; correct: boolean }[]): number | null {
  const first = new Map<string, boolean>()
  for (const a of attempts) if (!first.has(a.cardId)) first.set(a.cardId, a.correct)
  if (first.size === 0) return null
  return [...first.values()].filter(Boolean).length / first.size
}

/**
 * `triumphant` when the lesson went well (at least `GOOD_LESSON_RATE` right first time, or nothing
 * to judge), otherwise `comedic`. "Nothing to judge" is a lesson with no right/wrong answers, such
 * as score markings, which are self-paced tapping.
 */
export function lessonMood(attempts: readonly { cardId: string; correct: boolean }[]): SceneMood {
  const rate = firstTimeRate(attempts)
  return rate === null || rate >= GOOD_LESSON_RATE ? 'triumphant' : 'comedic'
}

/** A spoken reward line for one of `characterIds`, or undefined when none is authored. */
export function pickRewardLine(
  lines: readonly SpokenLine[],
  characterIds: readonly string[],
  random: () => number = Math.random,
): SpokenLine | undefined {
  const candidates = lines.filter((l) => l.reward && l.characterId !== undefined && characterIds.includes(l.characterId))
  return candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))]
}

/** The characters a scene shows, or none if it isn't in the manifest. */
export const sceneCharacters = (sceneId: string, manifest: MediaManifest = mediaManifest): string[] =>
  manifest.entries.find((e): e is SceneEntry => e.family === 'scene' && e.id === sceneId)?.characterIds ?? []

/**
 * The CSS motion for each character's reward still, after the "Reward animation direction" in
 * their sheet (`docs/characters/`): a lift, a nod, a head tilt or a bounce, then a settle.
 */
export type StillMotion = 'lift' | 'nod' | 'tilt' | 'bounce'
export const STILL_MOTIONS: Readonly<Record<string, StillMotion>> = {
  'maestra-vera': 'lift',
  toni: 'lift',
  karl: 'nod',
  alex: 'nod',
  ines: 'nod',
  nico: 'nod',
  ben: 'nod',
  mira: 'tilt',
  'frau-klose': 'tilt',
  'herr-berger': 'bounce',
}
export const stillMotion = (characterId: string): StillMotion => STILL_MOTIONS[characterId] ?? 'nod'

/** A character's reward still (#108): its URL against the app base, and its alt text. */
export interface RewardStill {
  src: string
  alt: string
}

export interface RewardOptions {
  /** The scene picked for this lesson's mood. */
  sceneId: string
  /** Defaults to the bundled manifest; its `fallbackScene` is tried after `sceneId`. */
  manifest?: MediaManifest
  /** Defaults to `resolveMedia` (cache, or network when online, or the fallback scene offline). */
  resolve?: (id: string) => Promise<ResolvedMedia | null>
  /** Reward stills by character id, for when no scene can play. */
  stills?: ReadonlyMap<string, RewardStill>
  /** Show only the poster (or a still image), with no motion. Defaults to `prefers-reduced-motion`. */
  reducedMotion?: boolean
  /** Called when the learner taps the card to skip the reward. */
  onSkip?: () => void
}

/** What ended up in the card. */
export type RewardShown = 'scene' | 'still' | 'none'

export interface RewardHandle {
  /** The card, to place in the checkpoint at once. It removes itself if nothing can be shown. */
  element: HTMLElement
  /** Resolves with what was shown, once it has loaded or everything has failed (or on `stop`). */
  shown: Promise<RewardShown>
  /** Jumps to the end: the scene holds its last frame, a still stops moving. */
  skip(): void
  /** Stops playback and frees the scene's `blob:` URL (when leaving the checkpoint). */
  stop(): void
}

const prefersReducedMotion = (doc: Document) => {
  try {
    return Boolean(doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  } catch {
    return false
  }
}

/** Resolves true once `el` has loaded, false if it fails (or `stop` runs first). */
const loaded = (el: HTMLElement, okEvent: string, onStop: (settle: () => void) => void) =>
  new Promise<boolean>((resolve) => {
    el.addEventListener(okEvent, () => resolve(true), { once: true })
    el.addEventListener('error', () => resolve(false), { once: true })
    onStop(() => resolve(false))
  })

/**
 * Builds the reward card for the checkpoint. The poster shows at once; the scene plays muted and
 * inline, once, holding its last frame. Under reduced motion only the poster (or a still, without
 * motion) is shown.
 */
export function renderReward(doc: Document, opts: RewardOptions): RewardHandle {
  const manifest = opts.manifest ?? mediaManifest
  const resolve = opts.resolve ?? ((id: string) => resolveMedia(id, { manifest }))
  const reducedMotion = opts.reducedMotion ?? prefersReducedMotion(doc)

  const figure = doc.createElement('figure')
  figure.className = 'checkpoint-reward'
  let stopped = false
  let video: HTMLVideoElement | undefined
  let current: ResolvedMedia | undefined
  const onStops: (() => void)[] = []
  const whenStopped = (settle: () => void) => onStops.push(settle)
  const isSkipped = () => figure.dataset.state === 'skipped'
  /** Pauses `v` on its last frame, now or once its duration is known. */
  const seekToEnd = (v: HTMLVideoElement) => {
    const seek = () => {
      try {
        v.pause()
        if (Number.isFinite(v.duration)) v.currentTime = v.duration
      } catch {
        // Nothing to skip yet.
      }
    }
    seek()
    if (!Number.isFinite(v.duration)) v.addEventListener('loadedmetadata', seek, { once: true })
  }

  const showScene = async (media: ResolvedMedia): Promise<boolean> => {
    current = media
    figure.dataset.reward = 'scene'
    figure.dataset.scene = media.entry.id
    if (reducedMotion) {
      if (!media.poster) return false
      const img = doc.createElement('img')
      img.className = 'checkpoint-reward-poster'
      img.alt = media.entry.alt
      const ok = loaded(img, 'load', whenStopped)
      img.src = media.poster
      figure.replaceChildren(img)
      return ok
    }
    const v = doc.createElement('video')
    v.className = 'checkpoint-reward-scene'
    v.muted = true
    v.defaultMuted = true
    v.setAttribute('muted', '')
    v.playsInline = true
    v.setAttribute('playsinline', '')
    v.preload = 'auto'
    v.setAttribute('aria-label', media.entry.alt)
    if (media.poster) v.setAttribute('poster', media.poster)
    v.addEventListener('ended', () => (figure.dataset.state = 'ended'), { once: true })
    const ok = loaded(v, 'loadeddata', whenStopped)
    v.src = media.src
    video = v
    figure.replaceChildren(v)
    if (isSkipped()) {
      // Tapped before the scene resolved: don't play it, just hold its last frame.
      seekToEnd(v)
      return ok
    }
    try {
      // Autoplay of a muted inline video is allowed; if a browser refuses, the poster stays.
      void Promise.resolve(v.play()).catch(() => undefined)
    } catch {
      // As above.
    }
    return ok
  }

  /**
   * Tries each character's still in turn until one loads. Stills are cached on first show, not
   * precached, so offline the first character's may be missing while another's is cached.
   */
  const showStill = async (characterIds: readonly string[]): Promise<boolean> => {
    for (const characterId of new Set(characterIds)) {
      if (stopped) return false
      const still = opts.stills?.get(characterId)
      if (!still) continue
      const img = doc.createElement('img')
      img.className = `checkpoint-reward-still reward-motion-${stillMotion(characterId)}`
      img.alt = still.alt
      figure.dataset.reward = 'still'
      figure.dataset.character = characterId
      delete figure.dataset.scene
      const ok = loaded(img, 'load', whenStopped)
      img.src = still.src
      figure.replaceChildren(img)
      if (await ok) return true
    }
    return false
  }

  const failed = () => {
    current?.release()
    current = undefined
    video?.pause?.()
    video = undefined
    figure.replaceChildren()
  }

  const shown = (async (): Promise<RewardShown> => {
    const characters: string[] = []
    const tried = new Set<string>()
    for (const id of [opts.sceneId, manifest.fallbackScene]) {
      if (stopped) return 'none'
      characters.push(...sceneCharacters(id, manifest))
      if (tried.has(id)) continue
      let media: ResolvedMedia | null = null
      try {
        media = await resolve(id)
      } catch {
        media = null
      }
      if (stopped) {
        media?.release()
        return 'none'
      }
      // Offline, `resolve` answers an uncached scene with the fallback scene: don't try it twice.
      if (!media || tried.has(media.entry.id)) {
        media?.release()
        tried.add(id)
        continue
      }
      tried.add(id).add(media.entry.id)
      if (await showScene(media)) return 'scene'
      failed()
    }
    if (!stopped && (await showStill(characters))) return 'still'
    failed()
    figure.remove()
    return 'none'
  })()

  const skip = () => {
    figure.dataset.state = 'skipped'
    // A scene that hasn't resolved yet checks this state in `showScene` and won't play.
    if (video) seekToEnd(video)
    opts.onSkip?.()
  }
  figure.addEventListener('click', skip)

  return {
    element: figure,
    shown,
    skip,
    stop() {
      if (stopped) return
      stopped = true
      for (const settle of onStops) settle()
      video?.pause?.()
      current?.release()
    },
  }
}
