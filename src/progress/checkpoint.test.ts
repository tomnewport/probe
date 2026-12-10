// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { createFeedback } from '../feedback/feedback'
import type { Progress, ReviewSchedule, SettingValue } from '../learner/repository'
import { NO_PLAYER_TYPE } from '../learn/playable.test-support'
import type { SyllabusContent } from '../syllabus/syllabus'
import {
  CHORD_HZ,
  CHORD_SECONDS,
  PULSE_PATTERN,
  buildCheckpoint,
  createRewards,
  formatSeconds,
  loadCheckpoint,
  renderCheckpoint,
  summariseAttempts,
  type CheckpointRepository,
} from './checkpoint'

const content: SyllabusContent = {
  tracks: [
    { id: 'a', title: 'Ankommen', lessonIds: ['a.1', 'a.2'] },
    { id: 'b', title: 'Probe', lessonIds: ['b.1'] },
  ],
  lessons: [
    { id: 'a.1', title: 'At the stage door', type: 'vocab', itemIds: ['x'] },
    { id: 'a.2', title: 'Meeting the director', type: 'conversation', itemIds: ['x'] },
    { id: 'b.1', title: 'Blocking', type: 'grammar', itemIds: ['x'] },
  ],
}

// Noon on 1 Dec 2026, a lessons day for the rotating daily goal.
const NOON = new Date(2026, 11, 1, 12).getTime()
const attempts = [
  { correct: true, responseMs: 2000 },
  { correct: false, responseMs: 4000 },
  { correct: true, responseMs: 3000 },
]

describe('summariseAttempts', () => {
  it('counts correct answers and averages response time over every answer', () => {
    expect(summariseAttempts(attempts)).toEqual({ correct: 2, answered: 3, averageMs: 3000 })
  })

  it('has no average when nothing was answered', () => {
    expect(summariseAttempts([])).toEqual({ correct: 0, answered: 0, averageMs: null })
  })
})

describe('formatSeconds', () => {
  it('shows seconds to one decimal place', () => {
    expect(formatSeconds(2440)).toBe('2.4 s')
    expect(formatSeconds(500)).toBe('0.5 s')
  })
})

describe('buildCheckpoint', () => {
  it('counts the lesson just completed toward the goal and offers the next lesson', () => {
    const data = buildCheckpoint(content, [{ id: 'a.1', status: 'completed', completedAt: NOON }], 2, attempts, NOON)
    expect(data.result).toEqual({ correct: 2, answered: 3, averageMs: 3000 })
    // 30 minutes by default: 7 lessons, capped at the 3 the course has, plus clearing reviews.
    expect(data.goal).toMatchObject({ main: { kind: 'lessons', target: 3 }, mainDone: 1, reviewsCleared: false, done: 1, total: 4 })
    expect(data.nextLesson).toMatchObject({ lesson: { id: 'a.2' }, status: 'not-started' })
  })

  it('has no next lesson when the course is done', () => {
    const progress = ['a.1', 'a.2', 'b.1'].map((id) => ({ id, status: 'completed' as const, completedAt: NOON }))
    const data = buildCheckpoint(content, progress, 0, attempts, NOON)
    expect(data.nextLesson).toBeNull()
    expect(data.goal).toMatchObject({ done: 4, total: 4 })
  })
})

describe('buildCheckpoint with lessons that have no player', () => {
  // Track a ends with a lesson of a type that has no player.
  const withScore: SyllabusContent = {
    tracks: [
      { id: 'a', title: 'Ankommen', lessonIds: ['a.1', 'a.score'] },
      { id: 'b', title: 'Probe', lessonIds: ['b.1'] },
    ],
    lessons: [
      { id: 'a.1', title: 'At the stage door', type: 'vocab', itemIds: ['x'] },
      { id: 'a.score', title: 'First rehearsal', type: NO_PLAYER_TYPE, itemIds: ['x'] },
      { id: 'b.1', title: 'Blocking', type: 'grammar', itemIds: ['x'] },
    ],
  }

  it('offers the next playable lesson, in the next track, and sizes the goal to playable lessons', () => {
    const data = buildCheckpoint(withScore, [{ id: 'a.1', status: 'completed', completedAt: NOON }], 0, attempts, NOON)
    expect(data.nextLesson).toMatchObject({ track: { id: 'b' }, lesson: { id: 'b.1' } })
    // Two playable lessons in the course, not three.
    expect(data.goal.main).toEqual({ kind: 'lessons', target: 2 })
  })

  it('has no next lesson once every playable lesson is done', () => {
    const progress = ['a.1', 'b.1'].map((id) => ({ id, status: 'completed' as const, completedAt: NOON }))
    const data = buildCheckpoint(withScore, progress, 0, attempts, NOON)
    expect(data.nextLesson).toBeNull()
    expect(data.goal).toMatchObject({ done: 3, total: 3 })
  })
})

class MemoryRepo implements CheckpointRepository {
  constructor(
    private progress: Progress[] = [],
    private reviews: ReviewSchedule[] = [],
    private settings: Record<string, SettingValue> = {},
  ) {}
  async listProgress() {
    return this.progress
  }
  async listDueReviews(now: number) {
    return this.reviews.filter((r) => r.due <= now)
  }
  async getSetting(key: string) {
    return this.settings[key]
  }
}

describe('loadCheckpoint', () => {
  it('reads progress, reviews due and daily minutes from the repository', async () => {
    const repo = new MemoryRepo(
      [{ id: 'a.1', status: 'completed', completedAt: NOON, updatedAt: 1 }],
      [
        { id: 'c1', due: NOON - 1, reps: 1, lapses: 0, params: {}, updatedAt: 1 },
        { id: 'c2', due: NOON + 1, reps: 1, lapses: 0, params: {}, updatedAt: 1 },
      ],
      // 5 minutes a day makes the goal a single lesson.
      { dailyMinutes: 5 },
    )
    const data = await loadCheckpoint(content, repo, attempts, NOON)
    expect(data.goal).toMatchObject({ main: { kind: 'lessons', target: 1 }, mainDone: 1, reviewsCleared: false, done: 1, total: 2 })
    expect(data.nextLesson?.lesson.id).toBe('a.2')
  })
})

describe('createRewards', () => {
  it('plays the chord and pulse through the shared helper', () => {
    const feedback = { sound: vi.fn(), vibrate: vi.fn() }
    const rewards = createRewards(feedback)
    rewards.chord()
    expect(feedback.sound).toHaveBeenCalledWith({ frequencies: CHORD_HZ, seconds: CHORD_SECONDS })
    expect(feedback.vibrate).not.toHaveBeenCalled()
    rewards.pulse()
    expect(feedback.vibrate).toHaveBeenCalledWith(PULSE_PATTERN)
  })

  it('speaks a reward line in the character’s voice only while sound is on, and stops it (#109)', async () => {
    const settings = { sound: false }
    const play = Object.assign(vi.fn(() => Promise.resolve()), { stop: vi.fn() })
    const rewards = createRewards({ sound: vi.fn(), vibrate: vi.fn() }, { play, enabled: () => settings.sound })
    rewards.line!({ audioId: 'tts.line.reward.karl', text: 'Na bitte!' })
    expect(play).not.toHaveBeenCalled()
    settings.sound = true
    rewards.line!({ audioId: 'tts.line.reward.karl', text: 'Na bitte!' })
    expect(play).toHaveBeenCalledWith({ audioId: 'tts.line.reward.karl', text: 'Na bitte!' })
    rewards.stop!()
    expect(play.stop).toHaveBeenCalledOnce()
    // A line that can't play is silent, and without a voice there is nothing to do.
    play.mockReturnValueOnce(Promise.reject(new Error('blocked')))
    expect(() => rewards.line!({ text: 'x' })).not.toThrow()
    const silent = createRewards({ sound: vi.fn(), vibrate: vi.fn() })
    expect(() => {
      silent.line!({ text: 'x' })
      silent.stop!()
    }).not.toThrow()
  })

  it('respects the toggles', () => {
    const vibrate = vi.fn(() => true)
    const createAudioContext = vi.fn()
    const settings = { sound: false, haptics: false, reactions: true }
    const rewards = createRewards(createFeedback({ vibrate, createAudioContext }, () => settings))
    rewards.chord()
    rewards.pulse()
    expect(createAudioContext).not.toHaveBeenCalled()
    expect(vibrate).not.toHaveBeenCalled()
    settings.haptics = true
    rewards.pulse()
    expect(vibrate).toHaveBeenCalledWith([...PULSE_PATTERN])
  })
})

describe('renderCheckpoint', () => {
  const render = (data = buildCheckpoint(content, [{ id: 'a.1', status: 'completed', completedAt: NOON }], 2, attempts, NOON)) => {
    const root = document.createElement('div')
    const rewards = { chord: vi.fn(), pulse: vi.fn() }
    const heading = renderCheckpoint(root, data, { rewards })
    return { root, rewards, heading }
  }

  it('shows the correct count, average response time, goal progress and next lesson', () => {
    const { root, heading } = render()
    expect(heading.textContent).toBe('Lesson complete')
    expect(heading.tabIndex).toBe(-1)
    expect(root.querySelector('[data-stat="correct"] dd')?.textContent).toBe('2 of 3')
    expect(root.querySelector('[data-stat="average"] dd')?.textContent).toBe('3.0 s')
    expect(root.querySelector('.checkpoint-goal-summary')?.textContent).toBe('1 of 4 done')
    const bar = root.querySelector('progress')!
    expect([bar.value, bar.max]).toEqual([1, 4])
    expect(root.querySelector('.checkpoint-next-lesson')?.textContent).toBe('Meeting the director')
    expect(root.querySelector('.checkpoint-next-detail')?.textContent).toBe('Ankommen · Conversation')
    // #175: the goal's button, directly under the goal, opens the next lesson; the Next lesson
    // section doesn't repeat the link.
    const goalNext = root.querySelector('.checkpoint-goal .goal-next')!
    expect(goalNext.querySelector('.goal-next-note')?.textContent).toBe('2 lessons left, then 2 reviews.')
    const action = goalNext.querySelector<HTMLAnchorElement>('.goal-next-action')!
    expect(action.getAttribute('href')).toBe('#/syllabus/a.2')
    expect(action.textContent).toBe('Start lesson')
    expect(action.getAttribute('aria-label')).toBe('Start lesson: Meeting the director')
    expect(root.querySelector('.checkpoint-action')).toBeNull()
  })

  it('offers the reviews under the goal when the lessons are done but reviews are due (#175)', () => {
    // The reported case: the lesson target met, the goal still short of done because of the reviews.
    const data = buildCheckpoint(content, [{ id: 'a.1', status: 'completed', completedAt: NOON }], 5, attempts, NOON, { dailyMinutes: 5 })
    const { root } = render(data)
    expect(root.querySelector('.checkpoint-goal-summary')?.textContent).toBe('1 of 2 done')
    expect(root.querySelector('.checkpoint-goal .goal-next-note')?.textContent).toBe('Reviews are the last step: 5 reviews due.')
    const action = root.querySelector<HTMLAnchorElement>('.checkpoint-goal .goal-next-action')!
    expect([action.textContent, action.getAttribute('href'), action.getAttribute('aria-label')]).toEqual([
      'Start reviews',
      '#/reviews',
      'Start reviews: 5 reviews due',
    ])
    // The next lesson keeps its own link, secondary to the goal's button.
    const next = root.querySelector<HTMLAnchorElement>('.checkpoint-next .checkpoint-action')!
    expect(next.getAttribute('href')).toBe('#/syllabus/a.2')
    expect(next.classList.contains('checkpoint-action-secondary')).toBe(true)
  })

  it('says when the goal is reached and the course is done', () => {
    const progress = ['a.1', 'a.2', 'b.1'].map((id) => ({ id, status: 'completed' as const, completedAt: NOON }))
    const { root } = render(buildCheckpoint(content, progress, 0, [], NOON))
    expect(root.querySelector('.checkpoint-goal-summary')?.textContent).toBe('Goal reached')
    expect(root.querySelector('[data-stat="average"] dd')?.textContent).toBe('–')
    expect(root.querySelector('.checkpoint-action')).toBeNull()
    expect(root.querySelector('.goal-next')).toBeNull()
    expect(root.querySelector('.checkpoint-next')?.textContent).toContain('You’ve done every lesson in the course.')
  })

  it('shows a dash, not "0 of 0", when the lesson had nothing to answer', () => {
    const { root } = render(buildCheckpoint(content, [{ id: 'a.1', status: 'completed', completedAt: NOON }], 2, [], NOON))
    expect(root.querySelector('[data-stat="correct"] dd')?.textContent).toBe('–')
    expect(root.querySelector('[data-stat="average"] dd')?.textContent).toBe('–')
  })

  it('plays the chord and the pulse once, and animates through the .checkpoint class', () => {
    const { root, rewards } = render()
    expect(rewards.chord).toHaveBeenCalledTimes(1)
    expect(rewards.pulse).toHaveBeenCalledTimes(1)
    expect(root.firstElementChild?.classList.contains('checkpoint')).toBe(true)
  })
})
