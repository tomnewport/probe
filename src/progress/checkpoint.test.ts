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

// Noon on 1 Dec 2026.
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
  it('counts the lesson just completed and offers the session’s next step', () => {
    const data = buildCheckpoint(content, [{ id: 'a.1', status: 'completed', completedAt: NOON }], 0, attempts, NOON)
    expect(data.result).toEqual({ correct: 2, answered: 3, averageMs: 3000 })
    expect(data.session).toMatchObject({ minutesDone: 0, minutesTarget: 30, reached: false })
    expect(data.session.steps.map((s) => s.title)).toEqual(['Meeting the director', 'Blocking'])
  })

  it('puts due reviews first', () => {
    const data = buildCheckpoint(content, [{ id: 'a.1', status: 'completed', completedAt: NOON }], 2, attempts, NOON)
    expect(data.session.steps[0]).toMatchObject({ kind: 'reviews', href: '#/reviews' })
  })

  it('offers nothing when the course is done and there is nothing else to play', () => {
    const progress = ['a.1', 'a.2', 'b.1'].map((id) => ({ id, status: 'completed' as const, completedAt: NOON }))
    expect(buildCheckpoint(content, progress, 0, attempts, NOON).session.steps).toEqual([])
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

  it('skips to the next playable lesson, in the next track', () => {
    const data = buildCheckpoint(withScore, [{ id: 'a.1', status: 'completed', completedAt: NOON }], 0, attempts, NOON)
    expect(data.session.steps.map((s) => s.href)).toEqual(['#/syllabus/b.1'])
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
  async listAttempts() {
    // Five minutes of answers today.
    return Array.from({ length: 16 }, (_, i) => ({ id: `t${i}`, itemId: 'x', exerciseType: 'x', correct: true, responseMs: 20_000, at: NOON - (15 - i) * 20_000, updatedAt: 1 }))
  }
  async getSetting(key: string) {
    return this.settings[key]
  }
}

describe('loadCheckpoint', () => {
  it('reads progress, reviews due, today’s answers and daily minutes from the repository', async () => {
    const repo = new MemoryRepo(
      [{ id: 'a.1', status: 'completed', completedAt: NOON, updatedAt: 1 }],
      [
        { id: 'c1', due: NOON - 1, reps: 1, lapses: 0, params: {}, updatedAt: 1 },
        { id: 'c2', due: NOON + 1, reps: 1, lapses: 0, params: {}, updatedAt: 1 },
      ],
      { dailyMinutes: 15 },
    )
    const data = await loadCheckpoint(content, repo, attempts, NOON)
    expect(data.session).toMatchObject({ minutesDone: 5, minutesTarget: 15, reached: false })
    expect(data.session.steps[0]).toMatchObject({ kind: 'reviews', detail: 'Warm-up · 1 card' })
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

  it('shows the correct count, average response time, and today’s session with Continue', () => {
    const { root, heading } = render()
    expect(heading.textContent).toBe('Lesson complete')
    expect(heading.tabIndex).toBe(-1)
    expect(root.querySelector('[data-stat="correct"] dd')?.textContent).toBe('2 of 3')
    expect(root.querySelector('[data-stat="average"] dd')?.textContent).toBe('3.0 s')
    const session = root.querySelector('.session')!
    expect(session.querySelector('h3')?.textContent).toBe('Today’s practice')
    expect(session.querySelector('.session-minutes')?.textContent).toBe('0 of 30 min today')
    // Reviews are due, so they come next; Continue opens them.
    const go = session.querySelector<HTMLAnchorElement>('.session-continue')!
    expect([go.textContent, go.getAttribute('href'), go.getAttribute('aria-label')]).toEqual(['Continue', '#/reviews', 'Continue: Reviews, warm-up · 2 cards'])
    expect([...session.querySelectorAll('.session-step-title')].map((e) => e.textContent)).toEqual(['Reviews'])
    // One way on: no other links.
    expect(root.querySelectorAll('a')).toHaveLength(1)
  })

  it('says when there is nothing left to play', () => {
    const progress = ['a.1', 'a.2', 'b.1'].map((id) => ({ id, status: 'completed' as const, completedAt: NOON }))
    const { root } = render(buildCheckpoint(content, progress, 0, [], NOON))
    expect(root.querySelector('[data-stat="average"] dd')?.textContent).toBe('–')
    expect(root.querySelector('.session-continue')).toBeNull()
    expect(root.querySelector('.session-empty')?.textContent).toBe('Nothing to practise right now.')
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
