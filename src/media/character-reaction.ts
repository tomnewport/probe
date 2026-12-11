/**
 * Character reactions during exercises (#117): a lesson's host character reacting, low on the
 * right above the answer input. `renderCharacterReaction` plays one #116 sprite sheet with CSS
 * `steps()`; `createReactionHost` decides when (see `reaction-rules.ts`) and puts it in a slot.
 *
 * Reactions are decorative (`aria-hidden`): the answer feedback is already announced. They never
 * hold anything up: nothing waits for an asset, and an asset that isn't cached while offline is
 * simply not shown.
 */
import { mediaManifest, resolveMedia, type LessonMediaService, type ResolvedMedia } from './media'
import type { MediaManifest, ReactionEntry, ReactionIntent } from './manifest'
import { decideReaction, initialReactionState, type ReactionEvent, type ReactionState } from './reaction-rules'

/** Default height of a reaction, in CSS px. Frames are square. */
export const REACTION_HEIGHT = 96

/** Fired on a reaction's element when a reaction that plays once has finished (or failed to load). */
export const REACTION_END = 'reactionend'

export interface CharacterReactionOptions {
  entry: Pick<ReactionEntry, 'id' | 'characterId' | 'intent' | 'loop' | 'frameCount' | 'fps' | 'sprite'>
  /** The sprite sheet's URL. */
  src: string
  /** The poster's URL, shown under reduced motion; null to hold the sheet's first frame instead. */
  poster: string | null
  /** Plays in a loop until stopped; defaults to the entry's `loop`. */
  loop?: boolean
  /** Show the poster frame only. Defaults to `prefers-reduced-motion`. */
  reducedMotion?: boolean
  /** Height in CSS px; defaults to `REACTION_HEIGHT`. */
  height?: number
}

export interface CharacterReaction {
  element: HTMLElement
  /** Stops playback and timers; the element stays where it is. */
  stop(): void
}

export const prefersReducedMotion = (doc: Document): boolean => {
  try {
    return Boolean(doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  } catch {
    return false
  }
}

/**
 * One reaction: the sprite sheet stepped through its frames (left to right, then top to bottom)
 * with CSS `steps()`, once or looping. A reaction that plays once fires `REACTION_END` on its
 * element when it has finished. Under reduced motion it shows the poster frame instead: held
 * while it loops, or for the clip's length before `REACTION_END`. If the image can't load,
 * `REACTION_END` fires at once.
 */
export function renderCharacterReaction(doc: Document, opts: CharacterReactionOptions): CharacterReaction {
  const { entry } = opts
  const loop = opts.loop ?? entry.loop
  const reducedMotion = opts.reducedMotion ?? prefersReducedMotion(doc)
  const height = opts.height ?? REACTION_HEIGHT
  const { columns, rows } = entry.sprite
  const seconds = (columns * rows) / Math.max(1, entry.fps)

  const element = doc.createElement('div')
  element.className = 'character-reaction'
  element.setAttribute('aria-hidden', 'true')
  element.dataset.reaction = entry.id
  element.dataset.character = entry.characterId
  element.dataset.intent = entry.intent
  element.dataset.loop = String(loop)
  element.style.width = `${height}px`
  element.style.height = `${height}px`

  let timer: ReturnType<typeof setTimeout> | undefined
  let done = false
  const finish = () => {
    if (done) return
    done = true
    if (timer !== undefined) clearTimeout(timer)
    element.dataset.state = 'ended'
    element.dispatchEvent(new (doc.defaultView?.CustomEvent ?? CustomEvent)(REACTION_END))
  }
  const later = (ms: number) => {
    timer = setTimeout(finish, ms)
  }

  const img = doc.createElement('img')
  img.alt = ''
  img.decoding = 'async'
  img.addEventListener('error', finish, { once: true })

  if (reducedMotion) {
    element.dataset.motion = 'reduced'
    if (opts.poster) {
      img.className = 'character-reaction-poster'
      img.src = opts.poster
      element.append(img)
    } else {
      // No poster: hold the sheet's first frame.
      const sheet = doc.createElement('div')
      sheet.className = 'character-reaction-rows'
      sheet.style.height = `${rows * 100}%`
      img.className = 'character-reaction-sheet'
      img.style.width = `${columns * 100}%`
      img.src = opts.src
      sheet.append(img)
      element.append(sheet)
    }
    if (!loop) later(seconds * 1000)
    return { element, stop: () => timer !== undefined && clearTimeout(timer) }
  }

  // Rows move up one frame per row; within each row, the sheet moves left one frame at a time.
  const iterations = loop ? 'infinite' : '1'
  const sheet = doc.createElement('div')
  sheet.className = 'character-reaction-rows'
  sheet.style.height = `${rows * 100}%`
  sheet.style.animation = `character-reaction-rows ${seconds}s steps(${rows}) ${iterations}`
  img.className = 'character-reaction-sheet'
  img.style.width = `${columns * 100}%`
  img.style.animation = `character-reaction-columns ${seconds / rows}s steps(${columns}) ${loop ? 'infinite' : String(rows)}`
  img.src = opts.src
  sheet.append(img)
  element.append(sheet)
  if (!loop) {
    sheet.addEventListener('animationend', (e) => {
      if (e.target === sheet) finish()
    })
    // In case `animationend` never comes (e.g. a background tab): a little after the clip's length.
    later(seconds * 1000 + 250)
  }
  return {
    element,
    stop() {
      if (timer !== undefined) clearTimeout(timer)
      sheet.style.animationPlayState = 'paused'
      img.style.animationPlayState = 'paused'
    },
  }
}

export interface ReactionHostOptions {
  /** The lesson's host character. */
  hostId: string
  /** Where the reactions come from; defaults to the bundled manifest. */
  manifest?: MediaManifest
  /** Defaults to `resolveMedia`: the cache, or the network when online; null when offline and uncached. */
  resolve?: (id: string) => Promise<ResolvedMedia | null>
  /** The Character reactions setting, read before each reaction; defaults to on. */
  enabled?: () => boolean
  /** Show poster frames only. Defaults to `prefers-reduced-motion`. */
  reducedMotion?: boolean
  /** Called when the signature plays, with its day, so it can be stored. */
  onSignature?: (day: number) => void
  /** Random numbers in [0, 1), for whether the character turns up this time; injectable for tests. */
  random?: () => number
}

/**
 * The chance that the character turns up when a reaction is due. It appears at most once per
 * lesson (or Speed round), so a lesson may pass without it.
 */
export const APPEAR_CHANCE = 0.35

export interface ReactionHost {
  hostId: string
  /**
   * The element the reactions show in. Place it just above the answer input: it takes no space
   * itself, and a reaction sits on its right edge, rising above it, so nothing moves.
   */
  slot: HTMLElement
  /** Tells the host what happened; it may react. Returns at once. */
  handle(event: ReactionEvent): void
  /**
   * The day's goal is complete (`day` from `dayNumber`). `lastDay` is the day the signature last
   * played, as stored; the signature plays only if it hasn't already played today.
   */
  goalComplete(day: number, lastDay?: number): void
  /** The reaction playing now, if any. */
  readonly playing: ReactionIntent | undefined
  /** Stops and removes any reaction; later events are ignored. */
  dispose(): void
}

/** How long the character takes to leave, in ms (the `reaction-exit` animation). */
export const EXIT_MS = 300

/** Intents that were looping clips; they now play once too, but the next item still cuts them short. */
const isLooping = (intent: ReactionIntent) => intent === 'time_ticking' || intent === 'teaching'

/** The host's reaction for an intent, if the manifest has one. */
export const reactionFor = (manifest: MediaManifest, hostId: string, intent: ReactionIntent): ReactionEntry | undefined =>
  manifest.entries.find((e): e is ReactionEntry => e.family === 'reaction' && e.characterId === hostId && e.intent === intent)

/**
 * A lesson's host character: feeds events to `decideReaction` and plays what it decides in
 * `slot`. It turns up at most once per lesson, and then only with `APPEAR_CHANCE` each time a
 * reaction is due, so some lessons have none. It comes on, plays its clip once (never looping),
 * and leaves. The next item still cuts a `time_ticking` or `teaching` clip short.
 */
export function createReactionHost(doc: Document, opts: ReactionHostOptions): ReactionHost {
  const manifest = opts.manifest ?? mediaManifest
  const resolve = opts.resolve ?? ((id: string) => resolveMedia(id, { manifest }))
  const enabled = opts.enabled ?? (() => true)
  const slot = doc.createElement('div')
  slot.className = 'reaction-slot'
  slot.setAttribute('aria-hidden', 'true')

  let state: ReactionState = initialReactionState()
  let disposed = false
  // Each play gets a number; a play that resolves after a newer one (or a stop) is dropped.
  let token = 0
  let pending: ReactionIntent | undefined
  let current: { intent: ReactionIntent; reaction: CharacterReaction } | undefined
  // The character comes on at most once in this host's lesson or round.
  let appeared = false
  // End-to-end tests can fix the roll (`window.__probeReactionRoll = 0` makes it always appear).
  const random = opts.random ?? (() => (globalThis as { __probeReactionRoll?: number }).__probeReactionRoll ?? Math.random())

  const clear = () => {
    current?.reaction.stop()
    current?.reaction.element.remove()
    current = undefined
  }

  /** Lets the character walk off (CSS), then removes it; at once under reduced motion. */
  const exit = (element: HTMLElement) => {
    const reduced = opts.reducedMotion ?? prefersReducedMotion(doc)
    if (reduced) {
      element.remove()
      return
    }
    element.dataset.leaving = 'true'
    const gone = () => element.remove()
    element.addEventListener('animationend', (e) => e.target === element && gone(), { once: true })
    setTimeout(gone, EXIT_MS + 100)
  }

  const play = (intent: ReactionIntent) => {
    const entry = reactionFor(manifest, opts.hostId, intent)
    const mine = ++token
    pending = intent
    if (!entry) {
      pending = undefined
      return
    }
    void resolve(entry.id)
      .catch(() => null)
      .then((media) => {
        if (mine !== token || disposed) return
        pending = undefined
        // Offline and not cached: nothing is shown and the exercise carries on as before.
        if (!media || media.entry.family !== 'reaction') return
        clear()
        // Every clip plays once, never looping: on, one play, off.
        const reaction = renderCharacterReaction(doc, {
          entry: media.entry,
          src: media.src,
          poster: media.poster,
          reducedMotion: opts.reducedMotion,
          loop: false,
        })
        const mineNow = { intent, reaction }
        current = mineNow
        reaction.element.addEventListener(REACTION_END, () => {
          if (current !== mineNow) return
          current = undefined
          exit(reaction.element)
        })
        slot.replaceChildren(reaction.element)
      })
  }

  const apply = (event: ReactionEvent) => {
    if (disposed) return
    const decision = decideReaction(state, event)
    state = decision.state
    if (!enabled()) {
      // Turned off: keep counting, but show nothing (and stop anything already showing).
      token++
      pending = undefined
      clear()
      return
    }
    if (decision.stop) {
      if (pending && isLooping(pending)) {
        token++
        pending = undefined
      }
      if (current && isLooping(current.intent)) clear()
    }
    if (decision.play) {
      // The daily signature at the checkpoint is a reward, not a lesson appearance: it always plays.
      if (decision.play !== 'signature') {
        if (appeared || random() >= APPEAR_CHANCE) return
        appeared = true
      }
      play(decision.play)
      if (decision.play === 'signature' && event.type === 'goal-complete') opts.onSignature?.(event.day)
    }
  }

  return {
    hostId: opts.hostId,
    slot,
    handle: apply,
    goalComplete(day, lastDay) {
      if (lastDay !== undefined) state = { ...state, signatureDay: lastDay }
      apply({ type: 'goal-complete', day })
    },
    get playing() {
      return current?.intent
    },
    dispose() {
      disposed = true
      token++
      clear()
    },
  }
}

/**
 * A host for a Speed round (#117), which has no lesson or track: any character, not the same as
 * the last lesson's or round's when there is a choice. Its reactions are prefetched. Undefined if
 * the manifest has no reactions.
 */
export function speedReactionHost(
  doc: Document,
  media: LessonMediaService,
  opts: Omit<ReactionHostOptions, 'hostId' | 'manifest' | 'resolve'> = {},
): ReactionHost | undefined {
  const picked = media.pick({ id: 'speed' })
  if (!picked) return undefined
  const manifest = media.manifest ?? mediaManifest
  const reactions = manifest.entries.filter((e) => e.family === 'reaction' && e.characterId === picked.hostId).map((e) => e.id)
  void Promise.resolve()
    .then(() => media.prefetch(reactions))
    .catch(() => undefined)
  return createReactionHost(doc, { ...opts, hostId: picked.hostId, manifest, resolve: media.resolve?.bind(media) })
}
