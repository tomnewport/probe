// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContentBundle } from '../../content/schema'
import { feed, memoryRepo, post } from '../../video-feed/fixtures.test-support'
import { likePost, readPostState, writePostState } from '../../video-feed/state'
import { MINIGAMES } from '../registry'
import { runMinigame, type MinigameRun } from '../runner'
import { createVideoFeed, videoFeed } from './game'

const runs: MinigameRun[] = []
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
})
afterEach(() => { for (const run of runs) run.stop(); runs.length = 0; vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers() })
const settle = () => vi.advanceTimersByTimeAsync(25)
const deferred = () => {
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

function setup(storage = memoryRepo()) {
  const root = document.createElement('div')
  document.body.replaceChildren(root)
  const reward = vi.fn()
  const game = createVideoFeed({
    repo: storage.repo, loadFeed: async () => feed, answerMs: 1000, cooldownMs: 60_000,
    playerOptions: { resolveUrl: async (url) => url, cacheVideo: async () => true },
  })
  const run = runMinigame({ root, game, content: {} as ContentBundle, base: '/probe/', onReward: reward })
  runs.push(run)
  const button = (label: string) => [...root.querySelectorAll('button')].find((b) => b.textContent === label)!
  const watch = async (username = 'nico') => {
    button(`Watch post by @${username}`).click()
    await settle()
    root.querySelector('video')!.dispatchEvent(new Event('ended'))
    await settle()
  }
  const answer = async (index: number) => {
    root.querySelectorAll<HTMLButtonElement>('.video-choices button')[index].click()
    await settle()
  }
  return { root, run, reward, button, watch, answer, repo: storage.repo, settings: storage.settings, attempts: storage.attempts }
}

describe('video feed minigame', () => {
  it('uses the framework learner repository and app base', async () => {
    const storage = memoryRepo()
    const root = document.createElement('div')
    document.body.replaceChildren(root)
    const loadFeed = vi.fn(async () => feed)
    const run = runMinigame({
      root, content: {} as ContentBundle, repo: Promise.resolve(storage.repo), base: '/probe/',
      game: createVideoFeed({ loadFeed, playerOptions: { resolveUrl: async (url) => url } }),
    })
    runs.push(run)
    await settle()
    expect(loadFeed).toHaveBeenCalledWith('/probe/')
    root.querySelector<HTMLButtonElement>('.video-watch')!.click()
    await settle()
    expect(root.querySelector('video')!.src).toContain(`/probe/${post.src}`)
    expect((await readPostState(storage.repo, post.id)).availableAt).toBeGreaterThan(Date.now())
  })

  it('registers for Speed/daily bonus and collects only after both correct answers', async () => {
    expect(MINIGAMES).toContain(videoFeed)
    const g = setup()
    await settle()
    await g.watch()
    await g.answer(post.questions[0].answerIndex)
    expect(g.root.textContent).toContain('Score: 0')
    expect(g.button('Liked (0)')).toBeDefined()
    await g.answer(post.questions[1].answerIndex)
    expect(g.attempts).toHaveLength(2)
    expect(g.attempts.every((a) => a.correct && a.exerciseType === 'video-feed-listening')).toBe(true)
    expect(g.root.textContent).toContain('Score: 20')
    g.button('Liked (1)').click()
    await settle()
    expect(g.root.querySelectorAll('article')).toHaveLength(1)
    g.button('Watch post by @nico').click()
    await settle()
    g.root.querySelector('video')!.dispatchEvent(new Event('ended'))
    await settle()
    expect(g.root.querySelector('.video-choices')).toBeNull()
    expect(g.attempts).toHaveLength(2)
    g.button('Finish round').click()
    expect(g.reward).toHaveBeenCalledWith(expect.objectContaining({ gameId: 'video-feed', score: 20 }))
    expect(g.root.querySelector('video[src]')).toBeNull()
  })

  it('retains failed posts on cooldown across restarts without revealing answers or replaying immediately', async () => {
    const g = setup()
    await settle()
    await g.watch()
    await g.answer(0)
    await g.answer(0)
    expect(g.root.textContent).toContain('No like this time')
    const failedCard = g.root.querySelector('[data-post-id="feed-pilot-01"]')!
    expect(failedCard.textContent).not.toContain('To the door')
    expect(failedCard.querySelector('video')).toBeNull()
    expect((await readPostState(g.repo, post.id)).availableAt).toBeGreaterThan(Date.now())
    g.run.stop()
    const reloaded = setup(g)
    await settle()
    expect(reloaded.root.querySelector('[data-post-id="feed-pilot-01"]')).toBeNull()
    expect(reloaded.root.querySelector('[data-post-id="feed-post-02"]')).not.toBeNull()
    await vi.advanceTimersByTimeAsync(60_100)
    expect(reloaded.root.querySelector('[data-post-id="feed-pilot-01"]')).not.toBeNull()
  })

  it('persists timeouts, stops the previous active video and cancels all work on navigation', async () => {
    const g = setup()
    await settle()
    await g.watch()
    const first = g.root.querySelector('video')!
    await vi.advanceTimersByTimeAsync(1100)
    expect(g.attempts[0]).toMatchObject({ correct: false, answer: 'timeout' })
    g.button('Watch post by @mira').click()
    await settle()
    expect(first.hasAttribute('src')).toBe(false)
    expect(g.root.querySelectorAll('video[src]')).toHaveLength(1)
    g.run.stop()
    await vi.advanceTimersByTimeAsync(5000)
    expect(g.attempts).toHaveLength(1)
    expect(g.reward).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps likes after reopening and excludes them from For you without awarding duplicates', async () => {
    const g = setup()
    await settle()
    await g.watch()
    await g.answer(2)
    await g.answer(0)
    g.run.stop()
    const reloaded = setup(g)
    await settle()
    expect(reloaded.root.querySelector('[data-post-id="feed-pilot-01"]')).toBeNull()
    expect(reloaded.button('Liked (1)')).toBeDefined()
    expect(reloaded.root.textContent).toContain('Score: 0')
  })

  it('explains empty liked, all-liked and cooldown states and returns posts when due', async () => {
    const storage = memoryRepo()
    const g = setup(storage)
    await settle()
    g.button('Liked (0)').click()
    await settle()
    expect(g.root.textContent).toContain('No liked posts yet')
    g.run.stop()
    for (const p of feed.posts) await writePostState(storage.repo, p.id, { availableAt: Date.now() + 60_000 })
    const cooling = setup(storage)
    await settle()
    expect(cooling.root.textContent).toContain('cooling down')
    expect(cooling.root.querySelector('article')).toBeNull()
    await vi.advanceTimersByTimeAsync(60_100)
    expect(cooling.root.querySelectorAll('article')).toHaveLength(2)
    cooling.run.stop()
    for (const p of feed.posts) await likePost(storage.repo, p.id, Date.now())
    const allLiked = setup(storage)
    await settle()
    expect(allLiked.root.textContent).toContain('You’ve liked every published post')
    allLiked.button('Liked (2)').click()
    await settle()
    expect(allLiked.root.querySelectorAll('article')).toHaveLength(2)
  })

  it('reports an uncached offline clip and permits retry without losing a like or answer', async () => {
    const storage = memoryRepo()
    const root = document.createElement('div')
    document.body.replaceChildren(root)
    const resolveUrl = vi.fn(async (_url: string): Promise<string | null> => null)
    const run = runMinigame({
      root, content: {} as ContentBundle,
      game: createVideoFeed({ repo: storage.repo, loadFeed: async () => feed, playerOptions: { resolveUrl, cacheVideo: async () => true } }),
    })
    runs.push(run)
    await settle()
    root.querySelector<HTMLButtonElement>('.video-watch')!.click()
    await settle()
    expect(root.textContent).toContain('unavailable right now')
    expect(await readPostState(storage.repo, post.id)).toEqual({ availableAt: 0 })
    expect(storage.attempts).toHaveLength(0)
    resolveUrl.mockImplementation(async (url) => url)
    ;[...root.querySelectorAll('button')].find((b) => b.textContent === 'Retry video')!.click()
    await settle()
    expect(root.querySelector('video[src]')).not.toBeNull()
  })

  it.each(['answer', 'like', 'state read'] as const)('settles the final %s before allowing Finish or another post/collection', async (phase) => {
    const g = setup()
    await settle()
    await g.watch()
    await g.answer(2)
    const gate = deferred()
    let pending = false
    let likedWritten = false
    const addAttempt = g.repo.addAttempt.bind(g.repo)
    const setSetting = g.repo.setSetting.bind(g.repo)
    const getSetting = g.repo.getSetting.bind(g.repo)
    g.repo.addAttempt = async (attempt) => {
      if (phase === 'answer' && attempt.itemId.endsWith('#q2')) {
        pending = true
        await gate.promise
      }
      return addAttempt(attempt)
    }
    g.repo.setSetting = async (key, value) => {
      const like = JSON.parse(String(value)).likedAt !== undefined
      if (phase === 'like' && like) { pending = true; await gate.promise }
      const result = await setSetting(key, value)
      if (like) likedWritten = true
      return result
    }
    g.repo.getSetting = async (key) => {
      if (phase === 'state read' && likedWritten) { pending = true; await gate.promise }
      return getSetting(key)
    }
    await g.answer(0)
    expect(pending).toBe(true)
    const finish = g.button('Finish round')
    expect(finish.disabled).toBe(true)
    expect(g.button('Liked (0)').disabled).toBe(true)
    finish.click()
    g.button('Liked (0)').click()
    g.button('Watch post by @mira').click()
    await settle()
    expect(g.reward).not.toHaveBeenCalled()
    expect(g.root.querySelector('video')!.getAttribute('aria-label')).toBe('Video by @nico')
    gate.resolve()
    await settle()
    expect((await readPostState(g.repo, post.id)).likedAt).toBeDefined()
    expect(g.root.textContent).toContain('Score: 20')
    expect(finish.disabled).toBe(false)
    finish.click()
    expect(g.reward).toHaveBeenCalledOnce()
    expect(g.reward).toHaveBeenCalledWith(expect.objectContaining({ score: 20 }))
  })

  it('removes stale cards before loading a different collection', async () => {
    const g = setup()
    await settle()
    const stale = g.button('Watch post by @nico')
    const gate = deferred()
    const getSetting = g.repo.getSetting.bind(g.repo)
    g.repo.getSetting = async (key) => { await gate.promise; return getSetting(key) }
    g.button('Liked (0)').click()
    expect(g.root.querySelector('article')).toBeNull()
    // A queued activation from the old collection must also be ignored.
    stale.click()
    await settle()
    expect(g.root.querySelector('video')).toBeNull()
    gate.resolve()
    await settle()
    expect(g.root.textContent).toContain('No liked posts yet')
    expect(g.root.querySelector('article')).toBeNull()
    expect(g.attempts).toHaveLength(0)
    expect(await readPostState(g.repo, post.id)).toEqual({ availableAt: 0 })
  })

  it('unlocks Finish when saving the like fails, without awarding unsaved points', async () => {
    const g = setup()
    await settle()
    await g.watch()
    await g.answer(2)
    const gate = deferred()
    const setSetting = g.repo.setSetting.bind(g.repo)
    g.repo.setSetting = async (key, value) => {
      if (JSON.parse(String(value)).likedAt !== undefined) await gate.promise
      return setSetting(key, value)
    }
    await g.answer(0)
    expect(g.button('Finish round').disabled).toBe(true)
    gate.reject(new Error('Storage write failed'))
    await settle()
    expect(g.root.textContent).toContain('couldn’t be saved')
    expect(g.button('Finish round').disabled).toBe(false)
    expect((await readPostState(g.repo, post.id)).likedAt).toBeUndefined()
    g.button('Finish round').click()
    expect(g.reward).toHaveBeenCalledWith(expect.objectContaining({ score: 0 }))
  })

  it('keeps settling a like when the completed card scrolls out of view', async () => {
    let visibility!: (entries: Partial<IntersectionObserverEntry>[]) => void
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: IntersectionObserverCallback) {
        visibility = (entries) => callback(entries as IntersectionObserverEntry[], this as unknown as IntersectionObserver)
      }
      observe() {}
      disconnect() {}
    })
    const g = setup()
    await settle()
    await g.watch()
    await g.answer(2)
    const gate = deferred()
    const setSetting = g.repo.setSetting.bind(g.repo)
    g.repo.setSetting = async (key, value) => {
      if (JSON.parse(String(value)).likedAt !== undefined) await gate.promise
      return setSetting(key, value)
    }
    await g.answer(0)
    visibility([{ target: g.root.querySelector('[data-post-id="feed-pilot-01"]')!, isIntersecting: false }])
    gate.resolve()
    await settle()
    expect(g.root.textContent).toContain('Score: 20')
    g.button('Finish round').click()
    expect(g.reward).toHaveBeenCalledWith(expect.objectContaining({ score: 20 }))
  })

  it('retains the earned score if the UI state read fails after the like is committed', async () => {
    const g = setup()
    await settle()
    await g.watch()
    await g.answer(2)
    let committed = false
    const setSetting = g.repo.setSetting.bind(g.repo)
    const getSetting = g.repo.getSetting.bind(g.repo)
    g.repo.setSetting = async (key, value) => {
      const saved = await setSetting(key, value)
      if (JSON.parse(String(value)).likedAt !== undefined) committed = true
      return saved
    }
    g.repo.getSetting = async (key) => {
      if (committed) throw new Error('State read failed')
      return getSetting(key)
    }
    await g.answer(0)
    expect(g.root.textContent).toContain('couldn’t be saved')
    expect(g.root.textContent).toContain('Score: 20')
    g.button('Finish round').click()
    expect(g.reward).toHaveBeenCalledWith(expect.objectContaining({ score: 20 }))
    g.repo.getSetting = getSetting
    expect((await readPostState(g.repo, post.id)).likedAt).toBeDefined()
  })
})
