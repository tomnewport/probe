import type { Minigame } from './minigame'

/**
 * Every minigame, in the order the Speed screen lists them. Games register by being
 * added here (the first ones are #49 and #50).
 */
export const MINIGAMES: readonly Minigame[] = []

/** A game chosen at random, or null when there are none. `random` returns [0, 1). */
export function pickRandomGame<T>(games: readonly T[], random: () => number = Math.random): T | null {
  if (games.length === 0) return null
  return games[Math.min(games.length - 1, Math.floor(random() * games.length))]
}
