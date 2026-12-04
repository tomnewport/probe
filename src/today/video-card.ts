import { dateSeed } from '../minigames/random'
import { dailyRandom, pickDailyPost, readDailyVideo, writeDailyVideo } from '../video-feed/daily'
import { loadVideoFeed, type VideoFeed, type VideoPost } from '../video-feed/model'
import { characterIdOf, playFeedPost, readStates, watchButton, type PlayerHooks } from '../video-feed/play'
import type { VideoPlayer } from '../video-feed/player'
import type { FeedRepository, PostState } from '../video-feed/state'
import { videosHash } from '../video-feed/videos'
import { CARD_FRONTS, handle } from './fronts'
import { fillPostCard, postMedia, type PostCastMember } from './post'

export interface VideoCardOptions {
  /** Where the likes, cooldowns, the day's pick and the answers are kept. */
  repo: Promise<FeedRepository>
  /** Loads `content/video-feed.json` (tests pass a fixture). */
  loadFeed?: (base: string) => Promise<VideoFeed>
  /** A random source in [0, 1) for the day's pick; by default seeded by the local date. */
  random?: () => number
  answerMs?: number
  cooldownMs?: number
  playerOptions?: PlayerHooks
}

export interface VideoCard {
  /** The card. The same element across refreshes, so Today can re-render around a post being watched. */
  readonly article: HTMLElement
  /** Brings the card up to date for `at`; leaves it as it is while a post is playing. Never rejects. */
  refresh(at: number): Promise<void>
  /** Stops playback, as when the learner leaves Today. A post left mid-way stays reserved. */
  stop(): void
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * Today's Video card (#161): one cast video a day, played inline in the feed with the feed's rules
 * (`../video-feed/play.ts`). The post is picked from those not liked and not cooling down, seeded
 * by the date, and kept for the day once picked, so it stays after a reload and after it has been
 * answered. Both answers right likes it ("Liked!"); otherwise it is deferred, and the card says so
 * for the rest of the day. With nothing left to offer, the card says the learner is all caught up.
 * Every state links to the liked videos (`#/videos`).
 */
export function createVideoCard(
  doc: Document,
  { base, now, member }: { base: string; now: () => number; member: (characterId: string) => PostCastMember | undefined },
  options: VideoCardOptions,
): VideoCard {
  const article = doc.createElement('article')
  let feed: VideoFeed | undefined
  let repo: FeedRepository | undefined
  let player: VideoPlayer | null = null
  let version = 0

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }
  const likedLink = () => {
    const a = el('a', 'Liked videos', 'today-action today-action-secondary')
    a.href = videosHash
    return a
  }
  const notice = (text: string) => {
    const p = el('p', text, 'video-post-notice')
    p.tabIndex = -1
    return p
  }

  /** The card for a post: its character, the square post, and its German caption. */
  const showPost = (post: VideoPost, media: Node, notes: Node[] = []) => {
    const characterId = characterIdOf(post.username)
    const caption = el('p', post.caption, 'today-video-caption')
    caption.lang = 'de'
    fillPostCard(article, base, {
      kind: 'video',
      title: 'Video',
      handle: `@${post.username}`,
      avatar: { characterId, member: member(characterId) },
      media,
      caption: [caption, ...notes],
      actions: [likedLink()],
    })
    article.dataset.postId = post.id
  }

  /** A card with no post: all caught up, or unavailable. */
  const showMessage = (caption: Node[], withFront: boolean) => {
    const { characterId } = CARD_FRONTS.video
    fillPostCard(article, base, {
      kind: 'video',
      title: 'Video',
      handle: handle(characterId),
      avatar: { characterId, member: member(characterId) },
      media: withFront ? postMedia(doc, [{ ...CARD_FRONTS.video, member: member(characterId) }], base) : null,
      caption,
      actions: [likedLink()],
    })
    delete article.dataset.postId
  }

  /** The square post as a still, once it can't be watched today. */
  const still = (post: VideoPost) => {
    const square = el('div', undefined, 'video-post-body today-video-media')
    const frame = el('div', undefined, 'today-video-still')
    if (post.poster) {
      const image = el('img')
      image.src = `${base}${post.poster}`
      image.alt = ''
      image.loading = 'lazy'
      image.width = post.width
      image.height = post.height
      image.addEventListener('error', () => image.remove(), { once: true })
      frame.append(image)
    }
    square.append(frame)
    return square
  }

  const render = (post: VideoPost, state: PostState, outcome: 'liked' | 'missed' | undefined, day: number, at: number) => {
    if (state.likedAt !== undefined) return showPost(post, still(post), [notice('Liked!')])
    if (outcome === 'missed') return showPost(post, still(post), [notice('No like this time. This post will return later.')])
    if (state.availableAt > at) return showPost(post, still(post), [notice('This post will return after its cooldown.')])
    const square = el('div', undefined, 'video-post-body today-video-media')
    square.append(watchButton(doc, post, base, () => start(post, square, day)))
    showPost(post, square)
  }

  /** Plays the day's post in its square, with the feed's timed questions. */
  const start = (post: VideoPost, square: HTMLElement, day: number) => {
    if (player || !repo) return
    const learner = repo
    version++
    square.replaceChildren(el('p', 'Loading video…', 'video-media-status'))
    let current: VideoPlayer | undefined
    const mine = () => current !== undefined && player === current
    const release = () => {
      current?.stop()
      if (mine()) player = null
    }
    const fail = () => {
      if (!mine()) return
      release()
      square.replaceChildren(notice('Your video progress couldn’t be saved. Try again later.'))
    }
    current = player = playFeedPost({
      root: square, post, base, now, repo: learner,
      answerMs: options.answerMs, cooldownMs: options.cooldownMs, playerOptions: options.playerOptions,
      onTaken: () => {
        if (!mine()) return
        release()
        void refresh(now())
      },
      saveOutcome: (liked) => writeDailyVideo(learner, { day, postId: post.id, outcome: liked ? 'liked' : 'missed' }),
      onOutcome: async () => {
        if (!mine()) return
        release()
        await refresh(now())
        article.querySelector<HTMLElement>('.video-post-notice')?.focus({ preventScroll: true })
      },
      onUnavailable: (released) => {
        const retry = el('button', 'Retry video')
        retry.type = 'button'
        retry.addEventListener('click', () => {
          void released.then(() => {
            if (!mine()) return
            release()
            start(post, square, day)
          }, fail)
        })
        square.append(retry)
      },
      onError: fail,
    })
  }

  // Until the first refresh settles, the card says it's loading, so Today can show it straight away.
  showMessage([el('p', 'Loading today’s video…', 'today-item-title')], false)

  async function refresh(at: number): Promise<void> {
    if (player) return
    const mine = ++version
    try {
      const learner = (repo = await options.repo)
      feed ??= await (options.loadFeed ?? loadVideoFeed)(base)
      const { posts } = feed
      const states = await readStates(learner, posts)
      const day = dateSeed(at)
      const record = await readDailyVideo(learner, day)
      let post = record && posts.find((p) => p.id === record.postId)
      if (!post) {
        post = pickDailyPost(posts, states, at, options.random ?? dailyRandom(at)) ?? undefined
        if (post) await writeDailyVideo(learner, { day, postId: post.id })
      }
      if (mine !== version || player) return
      if (post) return render(post, states.get(post.id)!, record?.postId === post.id ? record.outcome : undefined, day, at)
      const liked = posts.filter((p) => states.get(p.id)?.likedAt !== undefined).length
      showMessage([el('p', 'You’re all caught up', 'today-item-title'), el('p', plural(liked, 'liked video', 'liked videos'), 'today-item-detail')], true)
    } catch {
      if (mine !== version || player) return
      showMessage([el('p', 'Today’s video is unavailable right now.', 'today-item-title')], false)
    }
  }

  return {
    article,
    refresh,
    stop() {
      version++
      player?.stop()
      player = null
    },
  }
}
