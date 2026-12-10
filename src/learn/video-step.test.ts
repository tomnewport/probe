// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NewAttempt } from '../learner/repository'
import { post } from '../video-feed/fixtures.test-support'
import { LESSON_VIDEO_EXERCISE, answeredInLesson, lessonVideoAttempt, renderVideoStep, type VideoStep } from './video-step'

const steps: VideoStep[] = []
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
})
afterEach(() => {
  for (const step of steps) step.stop()
  steps.length = 0
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const painted = () => vi.advanceTimersByTimeAsync(20)
type Setup = { post?: typeof post; answered?: boolean; resolveUrl?: (url: string) => Promise<string | null>; onAnswer?: (a: NewAttempt) => Promise<void> }
function setup({ post: p = post, answered = false, resolveUrl = async (url) => url, onAnswer }: Setup = {}) {
  const root = document.createElement('div')
  document.body.replaceChildren(root)
  const attempts: NewAttempt[] = []
  const onDone = vi.fn()
  const step = renderVideoStep({
    root, post: p, base: '/probe/', answered, autofocus: true,
    playerOptions: { resolveUrl, cacheVideo: async () => true },
    onAnswer: onAnswer ?? (async (a) => void attempts.push(a)),
    onDone,
  })
  steps.push(step)
  const button = (name: string) => [...root.querySelectorAll('button')].find((b) => b.textContent === name)
  return { root, attempts, onDone, step, button, video: () => root.querySelector('video')! }
}

describe('lesson video attempts', () => {
  it('stores each answer on `<post id>#q<n>` as listening comprehension, with the chosen text', () => {
    expect(lessonVideoAttempt(post, { question: 1, choice: 0, correct: true, responseMs: 900, at: 5 })).toEqual({
      itemId: 'feed-pilot-01#q2', exerciseType: LESSON_VIDEO_EXERCISE, correct: true, answer: 'The chair', responseMs: 900, at: 5,
    })
  })

  it('counts a post as answered only when every question has a lesson attempt (feed attempts don’t count)', () => {
    const a = (itemId: string, exerciseType = LESSON_VIDEO_EXERCISE) => ({ itemId, exerciseType })
    expect(answeredInLesson(post, [a('feed-pilot-01#q1')])).toBe(false)
    expect(answeredInLesson(post, [a('feed-pilot-01#q1'), a('feed-pilot-01#q2', 'video-feed-listening')])).toBe(false)
    expect(answeredInLesson(post, [a('feed-pilot-01#q2'), a('feed-pilot-01#q1')])).toBe(true)
  })
})

describe('renderVideoStep', () => {
  it('plays the square post with its caption, asks both questions untimed, then shows feedback and Continue', async () => {
    const s = setup()
    await painted()
    expect(document.activeElement?.textContent).toBe('Character video')
    expect(s.root.querySelector('.video-post-user')?.textContent).toBe('@nico')
    expect(s.root.querySelector('.video-post-caption')?.getAttribute('lang')).toBe('de')
    expect(s.video().width).toBe(s.video().height)
    expect(s.video().controls).toBe(true)
    expect(s.button('Continue')).toBeUndefined() // the questions come first
    s.video().dispatchEvent(new Event('ended'))
    await vi.advanceTimersByTimeAsync(60_000) // untimed: nothing is answered for the learner
    expect(s.attempts).toEqual([])
    expect(s.root.querySelector('[role="timer"]')?.textContent).toContain('Take your time')
    expect(s.video().controls).toBe(true) // replay stays available while answering
    s.root.querySelectorAll<HTMLButtonElement>('.video-choices button')[1].click() // wrong
    await painted()
    expect(s.root.textContent).toContain(post.questions[1].prompt)
    s.root.querySelectorAll<HTMLButtonElement>('.video-choices button')[0].click() // right
    await painted()
    expect(s.attempts.map((a) => [a.itemId, a.correct, a.answer])).toEqual([
      ['feed-pilot-01#q1', false, 'Right'],
      ['feed-pilot-01#q2', true, 'The chair'],
    ])
    // Lesson feedback reveals the answer key, unlike the feed.
    expect(s.root.querySelector('.lesson-video-summary')?.textContent).toBe('1 of 2 right.')
    expect(s.root.querySelector('.lesson-video-answer')?.textContent).toBe('Answer: To the door')
    expect(document.activeElement).toBe(s.button('Continue'))
    s.button('Continue')!.click()
    expect(s.onDone).toHaveBeenCalledOnce()
    expect(s.root.querySelector('.lesson-video')).toBeNull()
  })

  it('replays without questions when they were answered on an earlier visit, with Continue straight away', async () => {
    const s = setup({ answered: true })
    await painted()
    expect(s.root.textContent).toContain('You’ve answered this video’s questions')
    s.video().dispatchEvent(new Event('ended'))
    await painted()
    expect(s.root.querySelector('.video-choices')).toBeNull()
    s.button('Continue')!.click()
    expect(s.onDone).toHaveBeenCalledOnce()
  })

  it('says when the video isn’t downloaded offline, and offers Retry and Skip video', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    let available = false
    const s = setup({ resolveUrl: async (url) => (available ? url : null) })
    await painted()
    expect(s.root.textContent).toContain('This video hasn’t been downloaded')
    expect(s.button('Skip video')).toBeDefined()
    online.mockReturnValue(true)
    available = true
    s.button('Retry video')!.click()
    await painted()
    expect(s.video().getAttribute('src')).toContain(post.src)
    expect(s.button('Skip video')).toBeUndefined()
  })

  it('lets the lesson go on when the post can’t be loaded', () => {
    const root = document.createElement('div')
    const onDone = vi.fn()
    steps.push(renderVideoStep({ root, post: undefined, base: '/', onAnswer: async () => {}, onDone }))
    expect(root.textContent).toContain('This video isn’t available right now')
    root.querySelector('button')!.click()
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('says an answer wasn’t saved and offers Skip video', async () => {
    const s = setup({ onAnswer: async () => { throw new Error('quota') } })
    await painted()
    s.video().dispatchEvent(new Event('ended'))
    await painted()
    s.root.querySelectorAll<HTMLButtonElement>('.video-choices button')[2].click()
    await painted()
    expect(s.root.textContent).toContain('Reopen the lesson to try again')
    expect(s.button('Skip video')).toBeDefined()
  })

  it('stops the video and removes the step without finishing it', async () => {
    const s = setup()
    await painted()
    const video = s.video()
    expect(video.hasAttribute('src')).toBe(true)
    s.step.stop()
    expect(video.hasAttribute('src')).toBe(false)
    expect(s.root.querySelector('.lesson-video')).toBeNull()
    expect(s.onDone).not.toHaveBeenCalled()
  })
})
