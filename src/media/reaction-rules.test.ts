import { describe, expect, it } from 'vitest'
import type { ReactionIntent } from './manifest'
import {
  APPROVAL_EVERY,
  TICKING_FROM,
  decideReaction,
  initialReactionState,
  type ReactionEvent,
  type ReactionState,
} from './reaction-rules'

/** Feeds events in order and returns what was played after each (undefined for nothing). */
const run = (events: ReactionEvent[], state: ReactionState = initialReactionState()) => {
  const played: (ReactionIntent | undefined)[] = []
  const stopped: boolean[] = []
  for (const event of events) {
    const decision = decideReaction(state, event)
    state = decision.state
    played.push(decision.play)
    stopped.push(Boolean(decision.stop))
  }
  return { played, stopped, state }
}
const right = (itemId = 'a'): ReactionEvent => ({ type: 'answer', itemId, correct: true })
const wrong = (itemId = 'a'): ReactionEvent => ({ type: 'answer', itemId, correct: false })

describe('decideReaction (#117)', () => {
  it('approves every third correct answer in a row, not the ones between', () => {
    expect(APPROVAL_EVERY).toBe(3)
    const { played } = run([right('a'), right('b'), right('c'), right('d'), right('e'), right('f'), right('g')])
    expect(played).toEqual([undefined, undefined, 'approval', undefined, undefined, 'approval', undefined])
  })

  it('approves a correct answer straight after a miss, and counts afresh from there', () => {
    const { played } = run([right('a'), wrong('b'), right('b'), right('c'), right('d'), right('e')])
    expect(played).toEqual([undefined, undefined, 'approval', undefined, undefined, 'approval'])
  })

  it('disapproves only on the second wrong attempt at an item: never the first, nor the third', () => {
    const { played } = run([wrong('a'), wrong('b'), wrong('a'), wrong('a'), wrong('b')])
    expect(played).toEqual([undefined, undefined, 'disapproval', undefined, 'disapproval'])
  })

  it('a correct answer in between doesn’t reset an item’s misses', () => {
    const { played } = run([wrong('a'), right('a'), wrong('a')])
    expect(played).toEqual([undefined, 'approval', 'disapproval'])
  })

  it('teaches on a first-exposure card or a hint, and the next item stops it', () => {
    const { played, stopped } = run([{ type: 'first-exposure' }, { type: 'item' }, { type: 'hint' }])
    expect(played).toEqual(['teaching', undefined, 'teaching'])
    expect(stopped).toEqual([false, true, false])
  })

  it('ticks once the timer is in its last 30%, and stops when the learner answers', () => {
    expect(TICKING_FROM).toBe(0.7)
    const { played, stopped, state } = run([
      { type: 'timer', used: 0.1 },
      { type: 'timer', used: 0.69 },
      { type: 'timer', used: 0.7 },
      { type: 'timer', used: 0.8 },
      right(),
    ])
    expect(played).toEqual([undefined, undefined, 'time_ticking', undefined, undefined])
    expect(stopped).toEqual([false, false, false, false, true])
    expect(state.ticking).toBe(false)
  })

  it('stops ticking when the timer stops, runs out, or the next item’s timer starts', () => {
    const late = { type: 'timer', used: 0.9 } as const
    expect(run([late, { type: 'timer-stop' }]).stopped).toEqual([false, true])
    expect(run([late, { type: 'timer', used: 1 }]).stopped).toEqual([false, true])
    expect(run([late, { type: 'timer', used: 0 }]).stopped).toEqual([false, true])
    // Nothing to stop when it wasn't ticking.
    expect(run([{ type: 'timer-stop' }, right()]).stopped).toEqual([false, false])
  })

  it('a correct answer while ticking stops the clock and may approve at the same time', () => {
    const decision = decideReaction({ ...initialReactionState(), ticking: true, missedLast: true }, right())
    expect(decision).toMatchObject({ play: 'approval', stop: true, state: { ticking: false } })
  })

  it('plays the signature once a day when the day’s goal is complete', () => {
    const { played, state } = run([
      { type: 'goal-complete', day: 100 },
      { type: 'goal-complete', day: 100 },
      { type: 'goal-complete', day: 101 },
    ])
    expect(played).toEqual(['signature', undefined, 'signature'])
    expect(state.signatureDay).toBe(101)
    // Already played today (as stored): not again.
    expect(run([{ type: 'goal-complete', day: 100 }], initialReactionState(100)).played).toEqual([undefined])
  })

  it('never changes the state it is given', () => {
    const state = initialReactionState()
    const frozen = JSON.stringify(state)
    decideReaction(state, wrong())
    decideReaction(state, { type: 'timer', used: 0.9 })
    expect(JSON.stringify(state)).toBe(frozen)
  })
})
