import { describe, expect, it } from 'vitest'
import {
  emptyLog,
  isGameDay,
  logSessionStep,
  parseLog,
  planSession,
  readSessionLog,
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
  dailyMinutes: 30,
  drills,
  games,
  now: NOON,
  ...over,
})
const kinds = (over: Partial<SessionInputs> = {}, count = 3) => planSession(inputs({ ...over, count })).steps.map((s) => `${s.kind}:${s.title}`)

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
    expect(warm).toMatchObject({ detail: 'Warm-up · 20 cards', href: '#/reviews' })
    // Already warmed up: due reviews wait until four more blocks are done.
    const log = { ...emptyLog(NOON), reviews: 1, speed: 1 }
    expect(kinds({ reviewsDue: 5, log, lessonsToday: 1 }, 1)).toEqual(['lesson:One'])
    expect(kinds({ reviewsDue: 5, log: { ...log, speed: 2 }, lessonsToday: 2 }, 1)).toEqual(['reviews:Reviews'])
  })

  it('counts the day in activities: its lessons and drills, and a warm-up if reviews are due', () => {
    // 30 minutes a day is four lessons and four drills.
    expect(planSession(inputs())).toMatchObject({ done: 0, target: 8, reached: false })
    expect(planSession(inputs({ reviewsDue: 3 }))).toMatchObject({ done: 0, target: 9 })
    const log = { ...emptyLog(NOON), speed: 2, reviews: 1 }
    expect(planSession(inputs({ lessonsToday: 3, log }))).toMatchObject({ done: 6, target: 9, reached: false })
    expect(planSession(inputs({ dailyMinutes: 15, lessonsToday: 2, log }))).toMatchObject({ done: 5, target: 5, reached: true })
  })

  it('offers today’s video and a bonus game once the day’s activities are done, then more practice', () => {
    const full = { ...emptyLog(NOON), speed: 4 }
    expect(kinds({ lessonsToday: 4, log: full }, 4)).toEqual(['video:Today’s video', 'bonus:Souffleur', 'lesson:One', 'speed:Listening drill'])
    expect(kinds({ lessonsToday: 4, log: { ...full, video: 1, bonus: 1 } }, 1)).toEqual(['lesson:One'])
    // The steps ahead count too: with 7 of 8 done, a drill completes the day, then the bonuses.
    expect(kinds({ lessonsToday: 4, log: { ...full, speed: 3 } }, 3)).toEqual(['speed:Find the place', 'video:Today’s video', 'bonus:Souffleur'])
    expect(planSession(inputs({ lessonsToday: 4, log: { ...full, speed: 3 } })).reached).toBe(false)
  })

  it('rotates the bonus game by the date', () => {
    const log = { ...emptyLog(NOON + DAY), speed: 4, video: 1 }
    expect(kinds({ lessonsToday: 4, now: NOON + DAY, log }, 1)).toEqual(['bonus:Dispo-Uhr'])
  })

  it('plays drills only once the course is done, and lessons only without drills', () => {
    expect(kinds({ lessonQueue: [] }, 3)).toEqual(['speed:Listening drill', 'speed:Find the place', 'speed:Listening drill'])
    expect(kinds({ drills: [] }, 3)).toEqual(['lesson:One', 'lesson:Two', 'lesson:Three'])
    expect(planSession(inputs({ drills: [], lessonQueue: [], games: [] })).steps).toEqual([])
  })

  it('sizes a day to pairs of lessons and drills', () => {
    expect([15, 30, 45, 60].map((m) => sessionSplit(m).lessons)).toEqual([2, 4, 6, 8])
    expect(sessionSplit(5)).toEqual({ lessons: 1, drills: 1 })
  })

  describe('game days (#226)', () => {
    const TODAY = NOON + DAY
    const day = (over: Partial<SessionInputs> = {}): Partial<SessionInputs> => ({ now: TODAY, log: emptyLog(TODAY), ...over })
    const game = games[Math.floor(dayNumber(TODAY) / 2) % games.length].title
    const other = games.find((g) => g.title !== game)!.title

    it('puts one game in the first Speed slot, within the same day’s size', () => {
      expect(isGameDay(dayNumber(NOON))).toBe(false)
      expect(isGameDay(dayNumber(TODAY))).toBe(true)
      expect(kinds(day(), 4)).toEqual(['lesson:One', `game:${game}`, 'lesson:Two', 'speed:Listening drill'])
      expect(kinds(day({ reviewsDue: 2 }), 3)).toEqual(['reviews:Reviews', 'lesson:One', `game:${game}`])
      expect(planSession(inputs(day())).target).toBe(planSession(inputs()).target)
    })

    it('credits a finished round once, and leaves the step until then', () => {
      const lesson = { lessonsToday: 1, lessonQueue: queue.slice(1) }
      expect(planSession(inputs(day(lesson)))).toMatchObject({ done: 1, steps: [{ kind: 'game' }, {}, {}] })
      const after = planSession(inputs(day({ ...lesson, log: { ...emptyLog(TODAY), bonus: 1 } })))
      expect(after).toMatchObject({ done: 2, steps: [{ kind: 'lesson', title: 'Two' }, { kind: 'speed' }, {}] })
      expect(planSession(inputs(day({ ...lesson, log: { ...emptyLog(TODAY), bonus: 3 } }))).done).toBe(2)
    })

    it('still offers a different game as the bonus', () => {
      const log = { ...emptyLog(TODAY), speed: 3, bonus: 1, video: 1 }
      expect(planSession(inputs(day({ lessonsToday: 4, log }))).reached).toBe(true)
      expect(kinds(day({ lessonsToday: 4, log }), 1)).toEqual([`bonus:${other}`])
      expect(kinds(day({ lessonsToday: 4, log: { ...log, bonus: 2 } }), 1)).toEqual(['lesson:One'])
    })

    it('uses the usual drill when there is no game, and rotates through every game', () => {
      expect(kinds(day({ games: [] }), 2)).toEqual(['lesson:One', 'speed:Listening drill'])
      const three = [...games, { id: 'c', title: 'C' }]
      const played = [1, 3, 5].map((n) => planSession(inputs({ now: NOON + n * DAY, log: emptyLog(NOON + n * DAY), games: three })).steps[1].title)
      expect(new Set(played).size).toBe(3)
    })
  })
})
