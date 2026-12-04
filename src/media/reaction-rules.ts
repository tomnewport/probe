import type { ReactionIntent } from './manifest'

/**
 * When a lesson's host character reacts during an exercise (#117). One pure function, so the
 * reactions stay occasional and the rules can be tested without a screen:
 *
 * - `approval`: on a correct answer straight after a miss, and otherwise on every third correct
 *   answer since the last approval.
 * - `disapproval`: only on the second wrong attempt at an item (a card asked again), never on
 *   the first, nor after.
 * - `time_ticking`: loops while a timer is in its last `TICKING_FROM` of its time, and stops
 *   when the learner answers (or the next item's timer starts).
 * - `teaching`: on a first-exposure card or when a hint is shown, looping until the next item.
 * - `signature`: once a day, when the day's goal is completed.
 */

/** Correct answers in a row (without a miss) between approvals. */
export const APPROVAL_EVERY = 3

/** Wrong attempts at one item before the host disapproves (only this one, not later ones). */
export const DISAPPROVAL_ON_MISS = 2

/** The share of a timer used up when `time_ticking` starts: its last 30%. */
export const TICKING_FROM = 0.7

export interface ReactionState {
  /** Correct answers since the last approval (or the start). */
  correctSinceApproval: number
  /** The previous answer was wrong. */
  missedLast: boolean
  /** Wrong attempts so far, by item. */
  misses: Readonly<Record<string, number>>
  /** `time_ticking` is playing. */
  ticking: boolean
  /** The day (see `dayNumber`) the signature last played, if ever. */
  signatureDay?: number
}

export type ReactionEvent =
  /** An answer to an item (a card id), right or wrong. */
  | { type: 'answer'; itemId: string; correct: boolean }
  /** The next item is shown (not a first-exposure card): a looping reaction stops. */
  | { type: 'item' }
  /** A first-exposure card is shown. */
  | { type: 'first-exposure' }
  /** A hint is shown. */
  | { type: 'hint' }
  /** A timer ticked: `used` is the share of its time used up, 0 to 1. */
  | { type: 'timer'; used: number }
  /** The timer stopped without an answer being reported (e.g. the item timed out or the round ended). */
  | { type: 'timer-stop' }
  /** The day's goal is complete, on `day` (see `dayNumber`). */
  | { type: 'goal-complete'; day: number }

export interface ReactionDecision {
  state: ReactionState
  /** The reaction to play now, replacing any that is playing. */
  play?: ReactionIntent
  /** Stop a looping reaction that is playing (`time_ticking` or `teaching`). */
  stop?: boolean
}

export const initialReactionState = (signatureDay?: number): ReactionState => ({
  correctSinceApproval: 0,
  missedLast: false,
  misses: {},
  ticking: false,
  ...(signatureDay === undefined ? {} : { signatureDay }),
})

/** What the host does for `event`, and the state to pass with the next event. Never mutates `state`. */
export function decideReaction(state: ReactionState, event: ReactionEvent): ReactionDecision {
  switch (event.type) {
    case 'answer': {
      // Answering stops the ticking clock, whatever else happens.
      const stop = state.ticking ? { stop: true } : {}
      const base = { ...state, ticking: false }
      if (event.correct) {
        if (state.missedLast) return { state: { ...base, missedLast: false, correctSinceApproval: 0 }, play: 'approval', ...stop }
        const count = state.correctSinceApproval + 1
        if (count >= APPROVAL_EVERY) return { state: { ...base, correctSinceApproval: 0 }, play: 'approval', ...stop }
        return { state: { ...base, correctSinceApproval: count }, ...stop }
      }
      const misses = (state.misses[event.itemId] ?? 0) + 1
      const next = { ...base, missedLast: true, misses: { ...state.misses, [event.itemId]: misses } }
      return misses === DISAPPROVAL_ON_MISS ? { state: next, play: 'disapproval', ...stop } : { state: next, ...stop }
    }
    case 'item':
      return { state: { ...state, ticking: false }, stop: true }
    case 'first-exposure':
    case 'hint':
      return { state: { ...state, ticking: false }, play: 'teaching' }
    case 'timer': {
      const late = event.used >= TICKING_FROM && event.used < 1
      if (late && !state.ticking) return { state: { ...state, ticking: true }, play: 'time_ticking' }
      if (!late && state.ticking) return { state: { ...state, ticking: false }, stop: true }
      return { state }
    }
    case 'timer-stop':
      return state.ticking ? { state: { ...state, ticking: false }, stop: true } : { state }
    case 'goal-complete':
      if (state.signatureDay === event.day) return { state }
      return { state: { ...state, ticking: false, signatureDay: event.day }, play: 'signature' }
  }
}
