import type { Minigame, MinigameContext, MinigameSession } from '../minigame'
import { loadVideoFeed, type VideoFeed, type VideoPost } from '../../video-feed/model'
import { renderVideoPost, type VideoPlayer, type VideoPlayerOptions } from '../../video-feed/player'
import { deferPost, likePost, readPostState, releasePost, reservePost, type FeedRepository, type PostState } from '../../video-feed/state'

export const VIDEO_FEED_ID = 'video-feed'
export const ANSWER_MS = 8_000
export const COOLDOWN_MS = 10 * 60_000
export const LIKE_POINTS = 20

export interface VideoFeedOptions {
  answerMs?: number
  cooldownMs?: number
  now?: () => number
  loadFeed?: (base: string) => Promise<VideoFeed>
  repo?: FeedRepository
  playerOptions?: Pick<VideoPlayerOptions, 'resolveUrl' | 'cacheVideo'>
}

export function createVideoFeed(options: VideoFeedOptions = {}): Minigame {
  return {
    id: VIDEO_FEED_ID,
    title: 'Video feed',
    description: 'Watch the cast. Get both listening questions right to collect a like.',
    start: (ctx) => startFeed(ctx, options),
  }
}
export const videoFeed = createVideoFeed()

function startFeed(ctx: MinigameContext, options: VideoFeedOptions): MinigameSession {
  const doc = ctx.root.ownerDocument
  const now = options.now ?? Date.now
  const base = ctx.base ?? import.meta.env.BASE_URL
  const answerMs = Math.max(1_000, options.answerMs ?? ANSWER_MS)
  const cooldownMs = Math.max(1_000, options.cooldownMs ?? COOLDOWN_MS)
  let stopped = false
  let generation = 0
  let player: VideoPlayer | undefined
  let active: string | undefined
  let collection = false
  let viewVersion = 0
  let rendering = false
  let settling = false
  let wake: ReturnType<typeof setTimeout> | undefined
  let observer: IntersectionObserver | undefined
  let repo: FeedRepository
  let posts: VideoPost[] = []
  const states = new Map<string, PostState>()
  const bodies = new Map<string, HTMLElement>()
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }
  const button = (label: string, action: () => void) => {
    const b = el('button', label)
    b.type = 'button'
    b.addEventListener('click', action)
    return b
  }
  const stopPlayer = () => {
    generation++
    player?.stop()
    player = undefined
    active = undefined
  }
  const toolbar = el('nav', undefined, 'video-feed-tabs')
  toolbar.setAttribute('aria-label', 'Video collections')
  const forYou = button('For you', () => {
    if (stopped || settling) return
    collection = false
    void render()
  })
  const liked = button('Liked (0)', () => {
    if (stopped || settling) return
    collection = true
    void render()
  })
  const finish = button('Finish round', () => { if (!stopped && !settling) ctx.end() })
  toolbar.append(forYou, liked, finish)
  const intro = el('p', `Watch a video, then answer two questions. ${answerMs / 1000} seconds each. Both right earns a like.`, 'video-feed-intro')
  const status = el('p', 'Loading posts…', 'video-feed-status')
  status.setAttribute('role', 'status')
  const list = el('div', undefined, 'video-feed-list')
  list.setAttribute('role', 'feed')
  list.setAttribute('aria-label', 'Video posts')
  ctx.root.classList.add('video-feed')
  ctx.root.replaceChildren(toolbar, intro, status, list)

  // Keep the final answer, persistent outcome and score in the same live session.
  // The video has ended and its timer is stopped while storage is settling.
  const setSettling = (value: boolean) => {
    settling = value
    if (stopped) return
    forYou.disabled = liked.disabled = finish.disabled = value
    for (const control of list.querySelectorAll('button')) control.disabled = value
    list.setAttribute('aria-busy', String(value || rendering))
    if (value) status.textContent = 'Saving result…'
  }
  const updateCount = () => {
    const count = posts.filter((post) => states.get(post.id)?.likedAt !== undefined).length
    liked.textContent = `Liked (${count})`
    forYou.setAttribute('aria-pressed', String(!collection))
    liked.setAttribute('aria-pressed', String(collection))
    return count
  }
  const recover = () => {
    if (stopped) return
    setSettling(false)
    stopPlayer()
    status.textContent = 'Your video progress couldn’t be saved. Reopen the feed to try again.'
    for (const b of list.querySelectorAll('button')) b.disabled = true
  }
  const watchButton = (post: VideoPost, body: HTMLElement) => {
    const label = `Watch post by @${post.username}`
    const view = viewVersion
    const b = button('', () => void activate(post, view))
    b.setAttribute('aria-label', label)
    if (post.poster) {
      const image = el('img')
      image.src = `${base}${post.poster}`
      image.alt = ''
      image.loading = 'lazy'
      image.width = post.width
      image.height = post.height
      image.addEventListener('error', () => image.remove(), { once: true })
      b.append(image)
    }
    b.append(el('span', label))
    b.className = 'video-watch'
    body.replaceChildren(b)
  }
  const refreshLater = () => {
    if (wake !== undefined) clearTimeout(wake)
    const waiting = posts.map((p) => states.get(p.id)!).filter((s) => s.likedAt === undefined && s.availableAt > now())
    if (!waiting.length) return
    const earliest = Math.min(...waiting.map((s) => s.availableAt))
    wake = setTimeout(() => {
      if (!stopped && !active && !collection) void render()
      else if (!stopped) refreshLater()
    }, Math.min(60_000, Math.max(100, earliest - now())))
  }

  async function activate(post: VideoPost, view = viewVersion) {
    if (stopped || rendering || settling || view !== viewVersion || active === post.id) return
    const state = states.get(post.id)
    if (!state || (collection ? state.likedAt === undefined : state.likedAt !== undefined || state.availableAt > now())) return
    const isCollection = collection
    const previous = active
    stopPlayer()
    if (previous) {
      const body = bodies.get(previous)
      if (body) {
        if (collection) watchButton(posts.find((p) => p.id === previous)!, body)
        else body.replaceChildren(el('p', 'This post will return after its cooldown.', 'video-post-notice'))
      }
    }
    active = post.id
    const mine = generation
    const body = bodies.get(post.id)!
    body.replaceChildren(el('p', 'Loading video…'))
    try {
      if (!isCollection) {
        const reserved = await reservePost(repo, post.id, now(), cooldownMs)
        if (stopped || mine !== generation) return
        if (!reserved) { active = undefined; await render(); return }
        states.set(post.id, reserved)
      }
      if (stopped || mine !== generation) return
      const reservation = states.get(post.id)?.availableAt ?? 0
      player = renderVideoPost({
        root: body, post, base, now,
        mode: isCollection ? { kind: 'collection' } : { kind: 'feed', answerMs },
        ...options.playerOptions,
        onAnswer: async (answer) => {
          if (answer.question === post.questions.length - 1) setSettling(true)
          await repo.addAttempt({
            itemId: `${post.id}#q${answer.question + 1}`,
            exerciseType: 'video-feed-listening',
            correct: answer.correct,
            answer: answer.choice === null ? 'timeout' : post.questions[answer.question].choices[answer.choice],
            responseMs: answer.responseMs, at: answer.at,
          })
        },
        onComplete: async (answers) => {
          if (stopped || mine !== generation) return
          try {
            const bothRight = answers.length === 2 && answers.every((answer) => answer.correct)
            const earned = bothRight && await likePost(repo, post.id, now())
            if (!bothRight) await deferPost(repo, post.id, now() + cooldownMs)
            if (stopped || mine !== generation) return
            // Award immediately after the successful write, even if the UI state read fails.
            if (earned) ctx.addScore(LIKE_POINTS)
            states.set(post.id, await readPostState(repo, post.id))
            if (stopped || mine !== generation) return
            stopPlayer()
            updateCount()
            const note = el('p', bothRight ? 'Liked! Find this post in your liked collection.' : 'No like this time. This post will return later.', 'video-post-notice')
            note.tabIndex = -1
            const completedView = viewVersion
            const next = button('Next post', () => {
              if (stopped || rendering || settling || completedView !== viewVersion) return
              const nextPost = posts.find((p) => {
                const s = states.get(p.id)!
                return s.likedAt === undefined && s.availableAt <= now()
              })
              if (nextPost && bodies.has(nextPost.id)) {
                bodies.get(nextPost.id)!.scrollIntoView?.({ block: 'center', behavior: 'instant' })
                void activate(nextPost)
              } else void render()
            })
            body.replaceChildren(note, next)
            status.textContent = bothRight ? 'New like collected.' : 'Keep listening. Try a different post.'
            note.focus({ preventScroll: true })
            refreshLater()
          } finally { setSettling(false) }
        },
        onUnavailable: () => {
          if (stopped || mine !== generation) return
          let released = Promise.resolve()
          if (!isCollection) {
            // A failed download is not an answered post; allow a deliberate retry.
            released = releasePost(repo, post.id, reservation).then(async () => {
              states.set(post.id, await readPostState(repo, post.id))
            })
            void released.catch(recover)
          }
          body.append(button('Retry video', () => {
            void released.then(() => {
              if (stopped || mine !== generation) return
              stopPlayer()
              void activate(post)
            }).catch(recover)
          }))
        },
        onError: recover,
      })
    } catch { recover() }
  }

  async function render() {
    if (stopped || settling) return
    stopPlayer()
    viewVersion++
    rendering = true
    const mine = generation
    observer?.disconnect()
    if (wake !== undefined) clearTimeout(wake)
    // Retire old cards before awaiting storage. Their callbacks also carry a view version.
    bodies.clear()
    list.replaceChildren()
    list.setAttribute('aria-busy', 'true')
    status.textContent = collection ? 'Loading liked posts…' : 'Loading posts…'
    updateCount()
    try {
      const entries = await Promise.all(posts.map(async (p) => [p.id, await readPostState(repo, p.id)] as const))
      if (stopped || mine !== generation) return
      for (const [id, state] of entries) states.set(id, state)
      const count = updateCount()
      const visible = posts.filter((p) => collection ? states.get(p.id)?.likedAt !== undefined
        : states.get(p.id)?.likedAt === undefined && states.get(p.id)!.availableAt <= now())
      if (!visible.length) {
        status.textContent = collection ? 'No liked posts yet. Get both questions right to collect your first.'
          : posts.length === 0 ? 'No videos have been published yet.'
          : count === posts.length ? 'You’ve liked every published post. Revisit them in Liked.'
          : `More posts are cooling down. The next returns in ${Math.max(1, Math.ceil((Math.min(...posts.filter((p) => states.get(p.id)?.likedAt === undefined).map((p) => states.get(p.id)!.availableAt)) - now()) / 60_000))} minute(s).`
      } else status.textContent = collection ? `${visible.length} liked ${visible.length === 1 ? 'post' : 'posts'}. Rewatch any time.` : 'Scroll to explore. Only the post you choose will play.'
      for (const [index, post] of visible.entries()) {
        const card = el('article', undefined, 'video-post')
        card.dataset.postId = post.id
        card.setAttribute('aria-label', `Post by @${post.username}`)
        card.setAttribute('aria-posinset', String(index + 1))
        card.setAttribute('aria-setsize', String(visible.length))
        const header = el('h3', `@${post.username}`, 'video-post-user')
        const caption = el('p', post.caption, 'video-post-caption')
        caption.lang = 'de'
        const body = el('div', undefined, 'video-post-body')
        bodies.set(post.id, body)
        watchButton(post, body)
        card.append(header, caption, body)
        list.append(card)
      }
      if (typeof IntersectionObserver !== 'undefined') {
        observer = new IntersectionObserver((entries) => {
          if (stopped || settling) return
          for (const entry of entries) {
            if (!entry.isIntersecting && (entry.target as HTMLElement).dataset.postId === active) {
              const id = active!
              stopPlayer()
              const body = bodies.get(id)!
              if (collection) watchButton(posts.find((p) => p.id === id)!, body)
              else body.replaceChildren(el('p', 'This post will return after its cooldown.', 'video-post-notice'))
              refreshLater()
            }
          }
        })
        for (const card of list.children) observer.observe(card)
      }
      refreshLater()
    } catch {
      if (!stopped && mine === generation) recover()
    } finally {
      if (!stopped && mine === generation) {
        rendering = false
        list.setAttribute('aria-busy', 'false')
      }
    }
  }

  void (async () => {
    try {
      const learner = options.repo ?? await ctx.repo
      if (!learner?.getSetting || !learner.setSetting) throw new Error('Storage unavailable')
      repo = learner as FeedRepository
      const feed = await (options.loadFeed ?? loadVideoFeed)(base)
      if (stopped) return
      posts = feed.posts
      await render()
    } catch {
      if (!stopped) status.textContent = 'The video feed couldn’t load. Check your connection and progress storage, then reopen it.'
    }
  })()

  return {
    stop() {
      stopped = true
      settling = false
      stopPlayer()
      observer?.disconnect()
      if (wake !== undefined) clearTimeout(wake)
    },
  }
}
