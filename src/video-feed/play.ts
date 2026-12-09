import type { VideoPost } from './model'
import { renderVideoPost, type VideoAnswer, type VideoPlayer, type VideoPlayerOptions } from './player'
import { deferPost, likePost, readPostState, releasePost, reservePost, type FeedRepository, type PostState } from './state'

/**
 * The feed's rules, shared by Today's Video card and the Liked videos screen (#161): watch a post,
 * answer its two questions against the clock, and both right likes it; otherwise it cools down.
 */
export const ANSWER_MS = 8_000
export const COOLDOWN_MS = 10 * 60_000
/** `exerciseType` of a feed question's attempt; the item is `<post id>#q<n>`. */
export const VIDEO_EXERCISE = 'video-feed-listening'

export type PlayerHooks = Pick<VideoPlayerOptions, 'resolveUrl' | 'cacheVideo'>

/** The cast character behind a post's username, e.g. `maestra_vera` → `maestra-vera`. */
export const characterIdOf = (username: string) => username.replace(/_/g, '-')

const element = <K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, text?: string, className?: string) => {
  const node = doc.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (className) node.className = className
  return node
}

/** The square button that starts a post: its poster (if it loads) under "Watch post by @…". */
export function watchButton(doc: Document, post: VideoPost, base: string, onClick: () => void): HTMLButtonElement {
  const label = `Watch post by @${post.username}`
  const b = element(doc, 'button', undefined, 'video-watch')
  b.type = 'button'
  b.setAttribute('aria-label', label)
  b.addEventListener('click', onClick)
  const image = posterImage(doc, post, base)
  if (image) b.append(image)
  b.append(element(doc, 'span', label))
  return b
}

/** A post's poster as a decorative, lazy `<img>` that removes itself if it fails to load; null if the post has none. */
export function posterImage(doc: Document, post: VideoPost, base: string): HTMLImageElement | null {
  if (!post.poster) return null
  const image = element(doc, 'img')
  image.src = `${base}${post.poster}`
  image.alt = ''
  image.loading = 'lazy'
  image.width = post.width
  image.height = post.height
  image.addEventListener('error', () => image.remove(), { once: true })
  return image
}

/** A post's state, for each post. */
export async function readStates(repo: Pick<FeedRepository, 'getSetting'>, posts: readonly VideoPost[]): Promise<Map<string, PostState>> {
  return new Map(await Promise.all(posts.map(async (p) => [p.id, await readPostState(repo, p.id)] as const)))
}

/** One answer, stored as an attempt like every other exercise's. */
export function recordAnswer(repo: FeedRepository, post: VideoPost, answer: VideoAnswer) {
  return repo.addAttempt({
    itemId: `${post.id}#q${answer.question + 1}`,
    exerciseType: VIDEO_EXERCISE,
    correct: answer.correct,
    answer: answer.choice === null ? 'timeout' : post.questions[answer.question].choices[answer.choice],
    responseMs: answer.responseMs,
    at: answer.at,
  })
}

export interface FeedPlayOptions {
  root: HTMLElement
  post: VideoPost
  base: string
  repo: FeedRepository
  now: () => number
  answerMs?: number
  cooldownMs?: number
  playerOptions?: PlayerHooks
  /** The post is liked or cooling down already, so it wasn't played. */
  onTaken(): void
  /**
   * Saved after the like or the deferral, even if playback has been stopped meanwhile, so a record
   * kept alongside the post's state (Today's pick) can't disagree with it.
   */
  saveOutcome?(liked: boolean): Promise<void>
  /** Both answers right (liked) or not (deferred). Not called once stopped. */
  onOutcome(liked: boolean): Promise<void> | void
  /** The video couldn't be loaded; `released` settles once the post may be played again. */
  onUnavailable?(released: Promise<void>): void
  /** Storage failed. */
  onError(): void
}

/**
 * Plays a post in the feed: reserves it first (leaving or reloading mid-post keeps it cooling
 * down), plays it with timed questions, records each answer as an attempt, then likes it when
 * both are right and defers it otherwise. A video that can't load releases the reservation.
 */
export function playFeedPost(o: FeedPlayOptions): VideoPlayer {
  const answerMs = Math.max(1_000, o.answerMs ?? ANSWER_MS)
  const cooldownMs = Math.max(1_000, o.cooldownMs ?? COOLDOWN_MS)
  const { repo, post, now } = o
  let stopped = false
  let player: VideoPlayer | undefined
  const fail = () => { if (!stopped) o.onError() }
  void (async () => {
    const reserved = await reservePost(repo, post.id, now(), cooldownMs)
    if (stopped) return
    if (!reserved) return o.onTaken()
    player = renderVideoPost({
      root: o.root, post, base: o.base, now,
      mode: { kind: 'feed', answerMs },
      ...o.playerOptions,
      onAnswer: (answer) => recordAnswer(repo, post, answer).then(() => undefined),
      onComplete: async (answers) => {
        if (stopped) return
        try {
          const liked = answers.length === post.questions.length && answers.every((a) => a.correct)
          if (liked) await likePost(repo, post.id, now())
          else await deferPost(repo, post.id, now() + cooldownMs)
          await o.saveOutcome?.(liked)
          if (!stopped) await o.onOutcome(liked)
        } catch { fail() }
      },
      onUnavailable: () => {
        if (stopped) return
        // A failed download is not an answered post; allow a deliberate retry.
        const released = releasePost(repo, post.id, reserved.availableAt)
        released.catch(fail)
        o.onUnavailable?.(released)
      },
      onError: fail,
    })
  })().catch(fail)
  return {
    stop() {
      stopped = true
      player?.stop()
    },
  }
}
