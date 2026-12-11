// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContentBundle, Lesson } from '../content/schema'
import { openLearnerRepository } from '../learner/idb'
import type { LearnerRepository } from '../learner/repository'
import { feed, post } from '../video-feed/fixtures.test-support'
import { VIDEO_EXERCISE } from '../video-feed/play'
import { playLesson, type LessonContent, type LessonSession } from './lesson-player'
import { LESSON_VIDEO_EXERCISE } from './video-step'

/** Character videos in lessons (#136): placement, attempts, completion, resuming and leaving. */

const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../content/bundle.json'), 'utf8')) as ContentBundle
const NOW = new Date(2026, 11, 1, 12).getTime()

const waitFor = async (check: () => unknown) => {
  for (let i = 0; i < 200; i++) {
    if (check()) return
    await new Promise((r) => setTimeout(r, 5))
  }
  throw new Error('timed out')
}

// A one-question story lesson, so the exercises are quick to get through.
const content = (videos: Lesson['videos']): LessonContent => ({
  ...bundle,
  tracks: [{ id: 't', title: 'Track', lessonIds: ['t.story'] }],
  lessons: [{ id: 't.story', title: 'Reading', type: 'story', itemIds: ['story.test'], videos }],
  stories: [
    {
      id: 'story.test',
      title: 'Ein Test',
      paragraphs: ['Die Probe ist um zehn.'],
      questions: [{ prompt: 'When is the rehearsal?', kind: 'short', answers: ['at ten', 'ten'] }],
    },
  ],
})

let repo: LearnerRepository
let root: HTMLElement
let session: LessonSession | undefined
let n = 0
beforeEach(async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  document.body.innerHTML = '<div id="lesson"></div>'
  root = document.getElementById('lesson')!
  repo = await openLearnerRepository({ factory: new IDBFactory(), now: () => NOW, newId: () => `id-${++n}` })
  await repo.putProgress({ id: 't.story', status: 'started' })
})
afterEach(() => {
  session?.dispose()
  session = undefined
  vi.restoreAllMocks()
})

const start = (placement: 'before' | 'after', opts: { loadFeed?: () => Promise<typeof feed>; base?: string } = {}) => {
  const c = content([{ postId: post.id, placement }])
  session = playLesson({
    root, lesson: c.lessons[0], content: c, repo, now: () => NOW, playPrompt: Object.assign(async () => {}, { stop() {} }),
    base: opts.base,
    videos: {
      loadFeed: 'loadFeed' in opts ? opts.loadFeed : async () => feed,
      playerOptions: { resolveUrl: async (url) => url, cacheVideo: async () => true },
    },
  })
  return session
}
const button = (name: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === name)
const video = () => root.querySelector('video')!
/** Ends the video and answers its questions (the given choices), waiting for each answer window. */
const answerVideo = async (choices: number[]) => {
  await waitFor(() => video()?.getAttribute('src'))
  video().dispatchEvent(new Event('ended'))
  for (const choice of choices) {
    await waitFor(() => root.querySelector<HTMLButtonElement>('.video-choices button:not([disabled])'))
    root.querySelectorAll<HTMLButtonElement>('.video-choices button')[choice].click()
    await waitFor(() => !root.querySelector('.video-choices button:not([disabled])') || choices.length === 1)
  }
  await waitFor(() => button('Continue'))
}
const answerStory = () => {
  const input = root.querySelector('input')!
  input.value = 'at ten'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  button('Continue')!.click()
}

describe('character videos in lessons', () => {
  it('plays a video placed before the exercises, records its answers as listening comprehension, then runs the lesson', async () => {
    const s = start('before')
    await s.ready
    expect(root.querySelector('.lesson-video [data-post-id="feed-pilot-01"]')).not.toBeNull()
    expect(root.querySelector('.story-title')).toBeNull()
    await answerVideo([post.questions[0].answerIndex, 1])
    expect(root.querySelector('.lesson-video-summary')?.textContent).toBe('1 of 2 right.')
    button('Continue')!.click()
    await waitFor(() => root.querySelector('.story-title'))
    expect(root.querySelector('.lesson-video')).toBeNull()
    answerStory()
    await s.finished

    const attempts = await repo.listAttempts()
    expect(attempts.map((a) => [a.itemId, a.exerciseType, a.correct])).toEqual([
      ['feed-pilot-01#q1', LESSON_VIDEO_EXERCISE, true],
      ['feed-pilot-01#q2', LESSON_VIDEO_EXERCISE, false],
      ['story.test#q1', 'story-short', true],
    ])
    // Recognition, not recall: nothing is scheduled, and the feed's like/cool-down state is untouched.
    expect(await repo.listReviews()).toEqual([])
    expect((await repo.listSettings()).filter((s) => s.id.startsWith('video-feed.'))).toEqual([])
    expect(attempts.some((a) => a.exerciseType === VIDEO_EXERCISE)).toBe(false)
    // The checkpoint counts the video's answers with the lesson's.
    expect(await repo.getProgress('t.story')).toMatchObject({ status: 'completed', completedAt: NOW })
    expect(root.querySelector('.checkpoint-result')?.textContent).toMatch(/^2 of 3 right/)
  })

  it('plays a video placed after the exercises before the checkpoint; the lesson completes on Continue', async () => {
    const s = start('after')
    await s.ready
    expect(root.querySelector('.lesson-video')).toBeNull()
    answerStory()
    await waitFor(() => root.querySelector('.lesson-video'))
    expect(root.querySelector('.story-title')).toBeNull()
    expect(document.activeElement?.textContent).toBe('Character video')
    await answerVideo([post.questions[0].answerIndex, post.questions[1].answerIndex])
    expect(await repo.getProgress('t.story')).toMatchObject({ status: 'started' })
    expect(root.querySelector('.checkpoint')).toBeNull()
    button('Continue')!.click()
    await s.finished
    expect(await repo.getProgress('t.story')).toMatchObject({ status: 'completed' })
    expect(root.querySelector('.checkpoint h2')?.textContent).toBe('Lesson complete')
    expect(root.querySelector('.checkpoint-result')?.textContent).toMatch(/^3 of 3 right/)
  })

  it('keeps earned answers when the learner leaves mid-lesson, and replays without questions on return', async () => {
    let s = start('before')
    await s.ready
    await answerVideo([0, 0])
    s.dispose()
    expect(root.querySelector('.lesson-video')).toBeNull()
    expect((await repo.listAttempts()).map((a) => a.itemId)).toEqual(['feed-pilot-01#q1', 'feed-pilot-01#q2'])

    root.replaceChildren()
    s = start('before')
    await s.ready
    expect(root.textContent).toContain('You’ve answered this video’s questions')
    await waitFor(() => video()?.getAttribute('src'))
    video().dispatchEvent(new Event('ended'))
    await new Promise((r) => setTimeout(r, 50))
    expect(root.querySelector('.video-choices')).toBeNull()
    button('Continue')!.click()
    await waitFor(() => root.querySelector('.story-title'))
    expect(await repo.listAttempts()).toHaveLength(2)
  })

  it('asks the questions again when a completed lesson is repeated', async () => {
    await repo.addAttempt({ itemId: 'feed-pilot-01#q1', exerciseType: LESSON_VIDEO_EXERCISE, correct: true, responseMs: 1, at: NOW - 1 })
    await repo.addAttempt({ itemId: 'feed-pilot-01#q2', exerciseType: LESSON_VIDEO_EXERCISE, correct: true, responseMs: 1, at: NOW - 1 })
    await repo.putProgress({ id: 't.story', status: 'completed', completedAt: NOW - 1 })
    const s = start('before')
    await s.ready
    await answerVideo([0, 0])
    expect(await repo.listAttempts()).toHaveLength(4)
  })

  it('stops the video when the learner leaves during it, and never completes the lesson', async () => {
    const s = start('after')
    await s.ready
    answerStory()
    await waitFor(() => video()?.getAttribute('src'))
    const playing = video()
    s.dispose()
    await s.finished
    expect(playing.hasAttribute('src')).toBe(false)
    expect(await repo.getProgress('t.story')).toMatchObject({ status: 'started' })
    expect(root.querySelector('.checkpoint')).toBeNull()
  })

  it('says a video is unavailable when the posts can’t load, and lets the learner go on', async () => {
    const s = start('before', { loadFeed: () => Promise.reject(new Error('offline')) })
    await s.ready
    expect(root.textContent).toContain('This video isn’t available right now')
    button('Continue')!.click()
    await waitFor(() => root.querySelector('.story-title'))
  })

  it('leaves videos out when there is no way to load the posts (no base URL)', async () => {
    const s = start('before', { loadFeed: undefined })
    await s.ready
    expect(root.querySelector('.lesson-video')).toBeNull()
    expect(root.querySelector('.story-title')).not.toBeNull()
  })
})
