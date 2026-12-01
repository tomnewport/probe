// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import type { Progress, ReviewSchedule, SettingValue } from '../learner/repository'
import type { SyllabusContent } from '../syllabus/syllabus'
import {
  CHORD_HZ,
  PULSE_PATTERN,
  browserRewardEnvironment,
  buildCheckpoint,
  createRewards,
  formatSeconds,
  loadCheckpoint,
  loadRewardSettings,
  renderCheckpoint,
  summariseAttempts,
  type CheckpointRepository,
  type RewardEnvironment,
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

describe('loadRewardSettings', () => {
  it('turns sound and haptics on unless stored as false', async () => {
    expect(await loadRewardSettings(new MemoryRepo())).toEqual({ sound: true, haptics: true })
    expect(await loadRewardSettings(new MemoryRepo([], [], { sound: false, haptics: true }))).toEqual({
      sound: false,
      haptics: true,
    })
    expect(await loadRewardSettings(new MemoryRepo([], [], { sound: true, haptics: false }))).toEqual({
      sound: true,
      haptics: false,
    })
  })
})

function fakeAudio() {
  const oscillators: { frequency: { value: number }; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; onended: null | (() => void) }[] = []
  const close = vi.fn(async () => {})
  const ctx = {
    currentTime: 0,
    destination: {},
    close,
    createGain: () => ({
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    }),
    createOscillator: () => {
      const osc = { type: '', frequency: { value: 0 }, connect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null }
      oscillators.push(osc)
      return osc
    },
  }
  const create = vi.fn(() => ctx as unknown as ReturnType<NonNullable<RewardEnvironment['createAudioContext']>>)
  return { create, oscillators, close }
}

describe('createRewards', () => {
  it('plays a three-note chord and closes the audio context when it ends', () => {
    const audio = fakeAudio()
    createRewards({ sound: true, haptics: true }, { createAudioContext: audio.create }).chord()
    expect(audio.oscillators.map((o) => o.frequency.value)).toEqual([...CHORD_HZ])
    expect(audio.oscillators.every((o) => o.start.mock.calls.length === 1 && o.stop.mock.calls.length === 1)).toBe(true)
    for (const o of audio.oscillators) o.onended?.()
    expect(audio.close).toHaveBeenCalledTimes(1)
  })

  it('pulses with the Vibration API', () => {
    const vibrate = vi.fn(() => true)
    createRewards({ sound: true, haptics: true }, { vibrate }).pulse()
    expect(vibrate).toHaveBeenCalledWith([...PULSE_PATTERN])
  })

  it('respects the toggles', () => {
    const audio = fakeAudio()
    const vibrate = vi.fn(() => true)
    const rewards = createRewards({ sound: false, haptics: false }, { createAudioContext: audio.create, vibrate })
    rewards.chord()
    rewards.pulse()
    expect(audio.create).not.toHaveBeenCalled()
    expect(vibrate).not.toHaveBeenCalled()
  })

  it('is a silent no-op without the APIs, and never throws', () => {
    const rewards = createRewards({ sound: true, haptics: true }, {})
    expect(() => (rewards.chord(), rewards.pulse())).not.toThrow()
    const broken = createRewards(
      { sound: true, haptics: true },
      {
        createAudioContext: () => {
          throw new Error('blocked')
        },
        vibrate: () => {
          throw new Error('blocked')
        },
      },
    )
    expect(() => (broken.chord(), broken.pulse())).not.toThrow()
  })
})

describe('browserRewardEnvironment', () => {
  it('calls navigator.vibrate with navigator as `this`, through createRewards', () => {
    const navigator = {
      vibrate: vi.fn(function (this: unknown, _pattern: number[]) {
        // The real method throws "Illegal invocation" when detached from navigator.
        if (this !== navigator) throw new TypeError('Illegal invocation')
        return true
      }),
    }
    const win = { navigator } as unknown as Window
    const env = browserRewardEnvironment(win)
    createRewards({ sound: false, haptics: true }, env).pulse()
    expect(navigator.vibrate).toHaveBeenCalledTimes(1)
    expect(navigator.vibrate.mock.contexts[0]).toBe(navigator)
    expect(navigator.vibrate).toHaveBeenCalledWith([...PULSE_PATTERN])
  })

  it('builds the audio context from window.AudioContext', () => {
    const audio = fakeAudio()
    const AudioContext = vi.fn(function () {
      return audio.create()
    })
    const win = { AudioContext, navigator: {} } as unknown as Window
    const env = browserRewardEnvironment(win)
    expect(AudioContext).not.toHaveBeenCalled()
    createRewards({ sound: true, haptics: false }, env).chord()
    expect(AudioContext).toHaveBeenCalledTimes(1)
    expect(audio.oscillators).toHaveLength(CHORD_HZ.length)
  })

  it('leaves both fields undefined when the APIs are missing', () => {
    const env = browserRewardEnvironment({ navigator: {} } as unknown as Window)
    expect(env.createAudioContext).toBeUndefined()
    expect(env.vibrate).toBeUndefined()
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
    const action = root.querySelector<HTMLAnchorElement>('.checkpoint-action')!
    expect(action.getAttribute('href')).toBe('#/syllabus/a.2')
    expect(action.textContent).toBe('Start')
    expect(action.getAttribute('aria-label')).toBe('Start: Meeting the director')
  })

  it('says when the goal is reached and the course is done', () => {
    const progress = ['a.1', 'a.2', 'b.1'].map((id) => ({ id, status: 'completed' as const, completedAt: NOON }))
    const { root } = render(buildCheckpoint(content, progress, 0, [], NOON))
    expect(root.querySelector('.checkpoint-goal-summary')?.textContent).toBe('Goal reached')
    expect(root.querySelector('[data-stat="average"] dd')?.textContent).toBe('–')
    expect(root.querySelector('.checkpoint-action')).toBeNull()
    expect(root.querySelector('.checkpoint-next')?.textContent).toContain('You’ve done every lesson in the course.')
  })

  it('plays the chord and the pulse once, and animates through the .checkpoint class', () => {
    const { root, rewards } = render()
    expect(rewards.chord).toHaveBeenCalledTimes(1)
    expect(rewards.pulse).toHaveBeenCalledTimes(1)
    expect(root.firstElementChild?.classList.contains('checkpoint')).toBe(true)
  })
})
