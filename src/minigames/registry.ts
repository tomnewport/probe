import { derDieDas } from './der-die-das/game'
import { dispoUhr } from './dispo-uhr/game'
import type { Minigame } from './minigame'
import { souffleur } from './souffleur/game'
import { wegZurBuehne } from './weg-zur-buehne/game'
import { videoFeed } from './video-feed/game'

/**
 * Every minigame, in the order the Speed screen lists them. Games register by being
 * added here.
 */
export const MINIGAMES: readonly Minigame[] = [wegZurBuehne, dispoUhr, derDieDas, souffleur, videoFeed]

/** A game chosen at random, or null when there are none. `random` returns [0, 1). */
export function pickRandomGame<T>(games: readonly T[], random: () => number = Math.random): T | null {
  if (games.length === 0) return null
  return games[Math.min(games.length - 1, Math.floor(random() * games.length))]
}

/**
 * A deterministic random source in [0, 1) for a given 32-bit seed (mulberry32).
 * The same seed always gives the same sequence, so a pick made from it can be
 * repeated after a reload without storing it.
 */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
