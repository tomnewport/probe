import type { ScreenId } from '../shell/routes'
import { loadVideoFeed, type VideoFeed, type VideoPost } from './model'
import { readStates, watchButton, type PlayerHooks } from './play'
import { renderVideoPost, type VideoPlayer } from './player'
import type { FeedRepository } from './state'

const SCREEN: ScreenId = 'videos'
export const videosHash = `#/${SCREEN}`

export interface VideosOptions {
  /** The element inside the Liked videos screen, below its `h1`, that the list renders into. */
  root: HTMLElement
  repo: Promise<Pick<FeedRepository, 'getSetting'>>
  /** App base URL, for the feed, the posters and the videos. */
  base: string
  /** Loads `content/video-feed.json` (tests pass a fixture). */
  loadFeed?: (base: string) => Promise<VideoFeed>
  playerOptions?: PlayerHooks
  /** Today's video (#161), shown above the liked ones: a session's bonus step opens it. */
  today?: { readonly article: HTMLElement; refresh(at: number): Promise<void>; stop(): void }
  /** Called each time the screen is shown, e.g. to count the visit towards today's session. */
  onShow?: () => void
  now?: () => number
}

export interface Videos {
  /** Call whenever the shell shows a screen; returns when the screen has re-rendered. */
  onScreen(screen: ScreenId): Promise<void>
}

/**
 * Videos (`#/videos`, #161): today's video, when given, then the posts the learner has liked from
 * it, each replayable without questions, any time (offline too, once watched). One plays at a time; it
 * stops when it is scrolled out of view or the learner leaves the screen.
 */
export function mountVideos({ root, repo, base, loadFeed = loadVideoFeed, playerOptions, today, onShow, now = Date.now }: VideosOptions): Videos {
  const doc = root.ownerDocument
  let token = 0
  let player: VideoPlayer | undefined
  let active: string | undefined
  let observer: IntersectionObserver | undefined
  const bodies = new Map<string, HTMLElement>()

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }
  const stopPlayer = () => {
    player?.stop()
    player = undefined
    active = undefined
  }
  /** Back to the watch button, for the post that was playing. */
  const rest = (post: VideoPost) => {
    const body = bodies.get(post.id)
    if (body) body.replaceChildren(watchButton(doc, post, base, () => play(post)))
  }

  function play(post: VideoPost) {
    if (active === post.id) return
    const previous = active
    const before = previous ? posts.find((p) => p.id === previous) : undefined
    stopPlayer()
    if (before) rest(before)
    const body = bodies.get(post.id)
    if (!body) return
    active = post.id
    const mine = (player = renderVideoPost({
      root: body, post, base, mode: { kind: 'collection' }, ...playerOptions,
      onUnavailable: () => {
        const retry = el('button', 'Retry video')
        retry.type = 'button'
        retry.addEventListener('click', () => {
          if (player !== mine) return
          stopPlayer()
          play(post)
        })
        body.append(retry)
      },
    }))
  }

  let posts: VideoPost[] = []

  async function render(): Promise<void> {
    const mine = ++token
    stopPlayer()
    observer?.disconnect()
    bodies.clear()
    const status = el('p', 'Loading liked videos…', 'video-feed-status')
    status.setAttribute('role', 'status')
    const list = el('div', undefined, 'video-feed-list')
    list.setAttribute('role', 'feed')
    list.setAttribute('aria-label', 'Liked videos')
    const likedTitle = el('h2', 'Liked videos', 'video-feed-liked-title')
    if (today) {
      void today.refresh(now())
      root.replaceChildren(today.article, likedTitle, status, list)
    } else root.replaceChildren(status, list)
    try {
      const [learner, feed] = await Promise.all([repo, loadFeed(base)])
      const states = await readStates(learner, feed.posts)
      if (mine !== token) return
      posts = feed.posts.filter((p) => states.get(p.id)?.likedAt !== undefined)
      status.textContent = posts.length
        ? `${posts.length} liked ${posts.length === 1 ? 'video' : 'videos'}. Rewatch any time.`
        : 'No liked videos yet. Get both questions right on Today’s video to like it.'
      for (const [index, post] of posts.entries()) {
        const card = el('article', undefined, 'video-post')
        card.dataset.postId = post.id
        card.setAttribute('aria-label', `Post by @${post.username}`)
        card.setAttribute('aria-posinset', String(index + 1))
        card.setAttribute('aria-setsize', String(posts.length))
        const caption = el('p', post.caption, 'video-post-caption')
        caption.lang = 'de'
        const body = el('div', undefined, 'video-post-body')
        bodies.set(post.id, body)
        card.append(el('h2', `@${post.username}`, 'video-post-user'), caption, body)
        list.append(card)
        rest(post)
      }
      if (typeof IntersectionObserver !== 'undefined') {
        observer = new IntersectionObserver((entries) => {
          for (const entry of entries) {
            const id = (entry.target as HTMLElement).dataset.postId
            if (entry.isIntersecting || id !== active) continue
            stopPlayer()
            const post = posts.find((p) => p.id === id)
            if (post) rest(post)
          }
        })
        for (const card of list.children) observer.observe(card)
      }
    } catch {
      if (mine === token) status.textContent = 'Your liked videos couldn’t load. Check your connection and progress storage, then try again.'
    }
  }

  return {
    onScreen(screen) {
      if (screen === SCREEN) {
        onShow?.()
        return render()
      }
      // Leaving the screen stops the video.
      token++
      stopPlayer()
      today?.stop()
      observer?.disconnect()
      return Promise.resolve()
    },
  }
}
