/**
 * Answer cues: a short rising chime for a right answer, a soft falling one for a wrong
 * answer, and a little fanfare when a session is finished. Screens call `playCue()`; the app
 * connects it once to the shared `Feedback` helper (`setCuePlayer(cuePlayer(feedback))` in
 * main.ts), so the cues follow the Sound toggle and are silent where Web Audio is missing.
 * Until connected (and in tests) `playCue()` does nothing.
 */
import type { Feedback, Tone } from './feedback'

export type Cue = 'correct' | 'wrong' | 'complete'

interface Note extends Tone {
  /** When the note starts, in ms after the cue. */
  at: number
}

/** C6 then G6: bright and short. */
export const CORRECT_NOTES: readonly Note[] = [
  { frequencies: [1046.5], seconds: 0.1, at: 0 },
  { frequencies: [1567.98], seconds: 0.24, at: 80 },
]
/** E♭4 then B3: low and soft, a "not quite" rather than a buzzer. */
export const WRONG_NOTES: readonly Note[] = [
  { frequencies: [311.13], seconds: 0.14, at: 0 },
  { frequencies: [246.94], seconds: 0.28, at: 120 },
]
/** C5 E5 G5, then a C major chord an octave up. */
export const COMPLETE_NOTES: readonly Note[] = [
  { frequencies: [523.25], seconds: 0.14, at: 0 },
  { frequencies: [659.25], seconds: 0.14, at: 110 },
  { frequencies: [783.99], seconds: 0.14, at: 220 },
  { frequencies: [1046.5, 1318.51, 1567.98], seconds: 0.7, at: 330 },
]

const NOTES: Record<Cue, readonly Note[]> = { correct: CORRECT_NOTES, wrong: WRONG_NOTES, complete: COMPLETE_NOTES }

/** Plays cues through `feedback`; `schedule` is injectable for tests. */
export function cuePlayer(
  feedback: Pick<Feedback, 'sound'>,
  schedule: (fn: () => void, ms: number) => unknown = setTimeout,
): (cue: Cue) => void {
  return (cue) => {
    for (const { at, ...tone } of NOTES[cue]) {
      if (at === 0) feedback.sound(tone)
      else schedule(() => feedback.sound(tone), at)
    }
  }
}

let player: ((cue: Cue) => void) | null = null

/** Connects (or, with null, disconnects) the player used by `playCue`. */
export function setCuePlayer(next: ((cue: Cue) => void) | null): void {
  player = next
}

const listeners = new Set<(cue: Cue) => void>()

/** Tells `listener` about every cue played (sound or not), e.g. so the header can mark a right answer. */
export function onCue(listener: (cue: Cue) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Plays a cue, if a player is connected. Never throws. */
export function playCue(cue: Cue): void {
  for (const listener of listeners) {
    try {
      listener(cue)
    } catch {
      // A listener's failure never stops the cue.
    }
  }
  try {
    player?.(cue)
  } catch {
    // A cue that can't play is simply not heard.
  }
}
