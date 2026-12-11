import { describe, expect, it } from 'vitest'
import {
  ACTIVE_GAP_MS,
  activeMinutes,
  emptyLog,
  logSessionStep,
  parseLog,
  planSession,
  readSessionLog,
  sessionSegments,
  sessionSplit,
  SESSION_LOG_SETTING,
  type SessionInputs,
} from './session'
import { dayNumber } from './goals'

const NOON = new Date(2026, 11, 10, 12).getTime()
const MIN = 60_000
const DAY = 24 * 60 * MIN

const queue = ['One', 'Two', 'Three', 'Four'].map((title, i) => ({ id: `l${i + 1}`, title, track: 'Probe' }))
const drills = [
  { id: 'listening', title: 'Listening drill' },
  { id: 'find-the-place', title: 'Find the place' },
]
const games = [
  { id: 'dispo-uhr', title: 'Dispo-Uhr' },
  { id: 'souffleur', title: 'Souffleur' },
]
const inputs = (over: Partial<SessionInputs> = {}): SessionInputs => ({
  lessonQueue: queue,
  lessonsToday: 0,
  reviewsDue: 0,
  log: emptyLog(NOON),
  minutesDone: 0,
  minutesTarget: 30,
  drills,
  games,
  now: NOON,
  ...over,
})
const kinds = (over: Partial<SessionInputs> = {}, count = 3) => planSession(inputs({ ...over, count })).steps.map((s) => `${s.kind}:${s.title}`)

describe('activeMinutes', () => {
  it('counts the time between answers, but not breaks', () => {
    expect(activeMinutes([])).toBe(0)
    // Ten answers 30 s apart: 4.5 minutes between them, plus the first answer's 20 s.
    const run = Array.from({ length: 10 }, (_, i) => ({ at: NOON + i * 30_000, responseMs: 20_000 }))
    expect(activeMinutes(run)).toBe(4)
    // A two-hour break between two runs adds nothing but the next run's first answer.
    const later = run.map((a) => ({ ...a, at: a.at + 2 * 60 * MIN }))
    expect(activeMinutes([...later, ...run])).toBe(9)
    // Gaps and first answers are capped.
    expect(activeMinutes([{ at: NOON, responseMs: 10 * MIN }, { at: NOON + ACTIVE_GAP_MS, responseMs: 1 }])).toBe(2)
  })
})

describe('session log', () => {
  it('reads today’s counts and starts afresh on another day or a bad value', () => {
    const today = JSON.stringify({ day: dayNumber(NOON), speed: 2, reviews: 1, bonus: 0, video: 1 })
    expect(parseLog(today, NOON)).toEqual({ day: dayNumber(NOON), speed: 2, reviews: 1, bonus: 0, video: 1 })
    expect(parseLog(today, NOON + DAY)).toEqual(emptyLog(NOON + DAY))
    expect(parseLog('{nope', NOON)).toEqual(emptyLog(NOON))
    expect(parseLog(JSON.stringify({ day: dayNumber(NOON), speed: -1, reviews: 'x' }), NOON)).toEqual(emptyLog(NOON))
    expect(parseLog(undefined, NOON)).toEqual(emptyLog(NOON))
  })

  it('counts a finished step', async () => {
    const store = new Map<string, unknown>()
    const repo = {
      getSetting: async (key: string) => store.get(key) as string | undefined,
      setSetting: async (key: string, value: unknown) => {
        store.set(key, value)
        return { id: key, value: value as string, updatedAt: 0 }
      },
    }
    await logSessionStep(repo, 'speed', NOON)
    await logSessionStep(repo, 'speed', NOON)
    await logSessionStep(repo, 'bonus', NOON)
    expect(await readSessionLog(repo, NOON)).toMatchObject({ speed: 2, bonus: 1, reviews: 0, video: 0 })
    expect(store.has(SESSION_LOG_SETTING)).toBe(true)
  })
})

describe('planSession', () => {
  it('alternates lessons and Speed drills, rotating the drill', () => {
    expect(kinds({}, 5)).toEqual(['lesson:One', 'speed:Listening drill', 'lesson:Two', 'speed:Find the place', 'lesson:Three'])
  })

  it('resumes from what was done today', () => {
    // One lesson and one drill done: the next lesson in the queue, then the second drill.
    const log = { ...emptyLog(NOON), speed: 1 }
    expect(kinds({ lessonsToday: 1, log, lessonQueue: queue.slice(1) }, 2)).toEqual(['lesson:Two', 'speed:Find the place'])
    // A lesson done but no drill yet: a drill comes next.
    expect(kinds({ lessonsToday: 1, lessonQueue: queue.slice(1) }, 1)).toEqual(['speed:Listening drill'])
  })

  it('warms up with the reviews due, and brings them back after every few blocks if due again', () => {
    expect(kinds({ reviewsDue: 25 }, 2)).toEqual(['reviews:Reviews', 'lesson:One'])
    const warm = planSession(inputs({ reviewsDue: 25 })).steps[0]
    expect(warm).toMatchObject({ detail: 'Warm-up · 20 cards', minutes: 7, href: '#/reviews' })
    // Already warmed up: due reviews wait until four more blocks are done.
    const log = { ...emptyLog(NOON), reviews: 1, speed: 1 }
    expect(kinds({ reviewsDue: 5, log, lessonsToday: 1 }, 1)).toEqual(['lesson:One'])
    expect(kinds({ reviewsDue: 5, log: { ...log, speed: 2 }, lessonsToday: 2 }, 1)).toEqual(['reviews:Reviews'])
  })

  it('offers today’s video and a bonus game once the minutes are done, then more practice', () => {
    expect(kinds({ minutesDone: 30 }, 4)).toEqual(['video:Today’s video', 'bonus:Souffleur', 'lesson:One', 'speed:Listening drill'])
    const done = { ...emptyLog(NOON), video: 1, bonus: 1 }
    expect(kinds({ minutesDone: 40, log: done }, 1)).toEqual(['lesson:One'])
    // The steps ahead count their own minutes: with 26 done, a lesson reaches 30, then the bonuses.
    expect(kinds({ minutesDone: 26 }, 3)).toEqual(['lesson:One', 'video:Today’s video', 'bonus:Souffleur'])
    expect(planSession(inputs({ minutesDone: 26 })).reached).toBe(false)
  })

  it('rotates the bonus game by the date', () => {
    expect(kinds({ minutesDone: 30, now: NOON + DAY, log: { ...emptyLog(NOON + DAY), video: 1 } }, 1)).toEqual(['bonus:Dispo-Uhr'])
  })

  it('plays drills only once the course is done, and lessons only without drills', () => {
    expect(kinds({ lessonQueue: [] }, 3)).toEqual(['speed:Listening drill', 'speed:Find the place', 'speed:Listening drill'])
    expect(kinds({ drills: [] }, 3)).toEqual(['lesson:One', 'lesson:Two', 'lesson:Three'])
    expect(planSession(inputs({ drills: [], lessonQueue: [], games: [], minutesDone: 0 })).steps).toEqual([])
  })

  it('sizes a day to pairs of lessons and drills', () => {
    expect([15, 30, 45, 60].map((m) => sessionSplit(m).lessons)).toEqual([2, 4, 6, 8])
    expect(sessionSplit(5)).toEqual({ lessons: 1, drills: 1 })
  })
})

describe('sessionSegments', () => {
  const state = (segments: ReturnType<typeof sessionSegments>) => segments.map((s) => `${s.label}:${s.state}`)

  it('shows the four parts, marking what is done today and the part on screen', () => {
    const log = { ...emptyLog(NOON), reviews: 1 }
    expect(state(sessionSegments({ log, lessonsToday: 0, reviewsDue: 3 }, 'lesson'))).toEqual([
      'Warm-up:done',
      'Lesson:now',
      'Speed:todo',
      'Bonus:todo',
    ])
    expect(state(sessionSegments({ log: { ...emptyLog(NOON), speed: 1, video: 1 }, lessonsToday: 2, reviewsDue: 4 }, 'warm-up'))).toEqual([
      'Warm-up:now',
      'Lesson:done',
      'Speed:done',
      'Bonus:done',
    ])
  })

  it('counts the warm-up as done when nothing is due', () => {
    expect(state(sessionSegments({ log: emptyLog(NOON), lessonsToday: 0, reviewsDue: 0 }, null))[0]).toBe('Warm-up:done')
  })
})
