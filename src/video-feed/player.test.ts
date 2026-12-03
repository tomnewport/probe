// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { post } from './fixtures.test-support'
import { renderVideoPost, type VideoAnswer, type VideoPlayer } from './player'

const sessions: VideoPlayer[] = []
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
})
afterEach(() => {
  for (const player of sessions) player.stop()
  sessions.length = 0
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function setup(kind: 'feed' | 'lesson' = 'feed', cacheVideo = vi.fn(async (_url: string, _signal?: AbortSignal) => true)) {
  const root = document.createElement('div')
  document.body.replaceChildren(root)
  const answers: VideoAnswer[] = []
  const complete = vi.fn()
  const player = renderVideoPost({
    root, post, base: '/probe/', mode: kind === 'feed' ? { kind, answerMs: 1000 } : { kind },
    resolveUrl: async (url) => url, cacheVideo,
    onAnswer: async (answer) => { answers.push(answer) }, onComplete: complete,
  })
  sessions.push(player)
  const video = root.querySelector('video')!
  return { root, player, video, answers, complete, cacheVideo }
}
const painted = () => vi.advanceTimersByTimeAsync(20)

describe('shared square video/question player', () => {
  it('waits for playback, asks one question at a time and keeps correctness hidden', async () => {
    const p = setup()
    await vi.advanceTimersByTimeAsync(5000)
    expect(p.answers).toEqual([])
    expect(p.root.querySelector('.video-choices')).toBeNull()
    p.video.dispatchEvent(new Event('ended'))
    await painted()
    expect(p.video.controls).toBe(false)
    expect(p.root.textContent).toContain(post.questions[0].prompt)
    expect(p.root.textContent).not.toContain(post.questions[1].prompt)
    p.root.querySelectorAll<HTMLButtonElement>('.video-choices button')[0].click()
    await painted()
    expect(p.answers[0]).toMatchObject({ question: 0, correct: false, choice: 0 })
    expect(p.root.textContent).toContain(post.questions[1].prompt)
    expect(p.root.textContent).not.toMatch(/wrong|correct|answer was|No like/i)
    expect(p.root.querySelector('[data-correct]')).toBeNull()
    p.root.querySelectorAll<HTMLButtonElement>('.video-choices button')[0].click()
    await painted()
    expect(p.complete).toHaveBeenCalledOnce()
    expect(p.answers.map((a) => a.correct)).toEqual([false, true])
  })

  it('records each timeout once, including a click after the deadline, then cleans up timers/media', async () => {
    const p = setup()
    p.video.dispatchEvent(new Event('ended'))
    await vi.advanceTimersByTimeAsync(1200)
    expect(p.answers).toHaveLength(1)
    expect(p.answers[0]).toMatchObject({ choice: null, correct: false })
    p.player.stop()
    await vi.advanceTimersByTimeAsync(5000)
    p.video.dispatchEvent(new Event('ended'))
    expect(p.answers).toHaveLength(1)
    expect(p.complete).not.toHaveBeenCalled()
    expect(p.video.hasAttribute('src')).toBe(false)
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('offers untimed answering and replay controls under the lesson policy', async () => {
    const p = setup('lesson')
    p.video.dispatchEvent(new Event('ended'))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(p.answers).toHaveLength(0)
    expect(p.video.controls).toBe(true)
    expect(p.root.textContent).toContain('Take your time')
  })

  it('saves the full video before the element loads it, so one load never mixes network and cached ranges', async () => {
    let finish!: (saved: boolean) => void
    const cacheVideo = vi.fn((_url: string, _signal?: AbortSignal) => new Promise<boolean>((resolve) => { finish = resolve }))
    const p = setup('feed', cacheVideo)
    await painted()
    expect(cacheVideo).toHaveBeenCalledOnce()
    expect(cacheVideo.mock.calls[0][0]).toBe(`${location.origin}/probe/${post.src}`)
    expect(p.video.hasAttribute('src')).toBe(false)
    expect(p.video.controls).toBe(false) // nothing to play yet
    expect(p.root.textContent).toContain('Saving video for offline…')
    finish(true)
    await painted()
    expect(p.video.getAttribute('src')).toBe(`${location.origin}/probe/${post.src}`)
    expect(p.video.controls).toBe(true)
    expect(p.root.textContent).toContain('Available offline')
    p.video.dispatchEvent(new Event('loadeddata'))
    await painted()
    expect(cacheVideo).toHaveBeenCalledOnce()
  })

  it('still plays online when the video cannot be saved', async () => {
    const p = setup('feed', vi.fn(async () => { throw new Error('quota') }))
    await painted()
    expect(p.video.getAttribute('src')).toBe(`${location.origin}/probe/${post.src}`)
    expect(p.root.textContent).toContain('You can still watch it online')
  })

  it('cancels the download and never loads the video when stopped while saving', async () => {
    let signal: AbortSignal | undefined
    const p = setup('feed', vi.fn((_url: string, s?: AbortSignal) => {
      signal = s
      return new Promise<boolean>((_resolve, reject) => s?.addEventListener('abort', () => reject(new Error('aborted'))))
    }))
    await painted()
    p.player.stop()
    await painted()
    expect(signal?.aborted).toBe(true)
    expect(p.video.hasAttribute('src')).toBe(false)
  })

  it('keeps choices disabled until the answer window opens, so no press is silently dropped', async () => {
    const p = setup()
    await painted()
    p.video.dispatchEvent(new Event('ended'))
    const buttons = () => [...p.root.querySelectorAll<HTMLButtonElement>('.video-choices button')]
    expect(buttons()).toHaveLength(4)
    expect(buttons().every((b) => b.disabled)).toBe(true)
    await painted()
    expect(buttons().every((b) => !b.disabled)).toBe(true)
    buttons()[2].click()
    await vi.advanceTimersByTimeAsync(0)
    expect(p.answers).toHaveLength(1)
    expect(buttons().every((b) => b.disabled)).toBe(true) // question 2, before its window opens
    await painted()
    expect(buttons().every((b) => !b.disabled)).toBe(true)
  })

  it('treats a late click as a timeout even before the next timer tick', async () => {
    const p = setup()
    p.video.dispatchEvent(new Event('ended'))
    await painted()
    vi.setSystemTime(Date.now() + 1001)
    p.root.querySelectorAll<HTMLButtonElement>('.video-choices button')[2].click()
    await painted()
    expect(p.answers[0]).toMatchObject({ choice: null, correct: false })
  })

  it('pauses answer time in the background without resetting the remaining window', async () => {
    const p = setup()
    p.video.dispatchEvent(new Event('ended'))
    await vi.advanceTimersByTimeAsync(400)
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(5000)
    expect(p.answers).toHaveLength(0)
    hidden.mockReturnValue(false)
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(800)
    expect(p.answers[0]).toMatchObject({ choice: null, correct: false })
    expect(p.answers[0].responseMs).toBeLessThan(1500)
  })
})
