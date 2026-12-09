import type { CastEntry } from '../content/characters'
import type { ContentBundle } from '../content/schema'
import type { LearnerRepository } from '../learner/repository'

export type MinigameRepository = Pick<LearnerRepository, 'addAttempt'> &
  Partial<Pick<LearnerRepository, 'getSetting' | 'setSetting' | 'listProgress' | 'listReviews' | 'getReview' | 'putReview'>>

/**
 * The minigame interface. A minigame is a short Speed-mode bonus round that renders
 * into the element it is given and reads the shared content bundle, so it needs no
 * content of its own. The framework (`runMinigame`) owns the score and the end of
 * the game: the game reports points with `addScore` and calls `end` when it is over.
 */
export interface Minigame {
  /** Stable id, used in the route `#/speed/<id>`. Never change it once published. */
  id: string
  title: string
  /** One line saying what the game practises. */
  description: string
  /** Starts a round. Returns a session the framework stops if the learner leaves mid-game. */
  start(ctx: MinigameContext): MinigameSession | void
}

export interface MinigameContext {
  /** The element the game renders into. The framework shows the score and the end itself. */
  root: HTMLElement
  /** The shared content bundle (the same `content/bundle.json` the lessons use). */
  content: ContentBundle
  /** Shared learner storage and app base, for games with persistent collections/media. */
  repo?: Promise<MinigameRepository>
  base?: string
  /** The cast (`content/cast.json`), for character pictures with their content-hashed URLs. */
  cast?: Promise<readonly CastEntry[] | undefined>
  /** A random source in [0, 1), so tests can make a game deterministic. */
  random: () => number
  /** Adds points to the score; a negative number takes points away. */
  addScore(points: number): void
  /** The score so far. */
  readonly score: number
  /** Ends the round. Calls after the first are ignored. */
  end(): void
  /**
   * Reports a per-item countdown, so the host character can show time running out (#117):
   * the share of the item's time used up (0 to 1) on each tick, then `null` once the learner has
   * answered or the item has timed out. Optional: games without a countdown never call it.
   */
  timer?(used: number | null): void
}

export interface MinigameSession {
  /** Stops timers, audio and listeners. Called when the learner leaves before the end. */
  stop?(): void
}

/** What a finished round passes to the reward hook. */
export interface MinigameResult {
  gameId: string
  score: number
  /** Epoch ms when the round ended. */
  endedAt: number
}

/** Called once each time a round ends (not when the learner leaves mid-game). */
export type RewardHook = (result: MinigameResult) => void | Promise<void>
