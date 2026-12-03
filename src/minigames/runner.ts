import type { CastEntry } from '../content/characters'
import type { ContentBundle } from '../content/schema'
import type { Minigame, MinigameContext, MinigameRepository, MinigameResult, MinigameSession, RewardHook } from './minigame'

export interface RunOptions {
  /** The element the round (score and board) renders into. */
  root: HTMLElement
  game: Minigame
  content: ContentBundle
  repo?: Promise<MinigameRepository>
  base?: string
  cast?: Promise<readonly CastEntry[] | undefined>
  random?: () => number
  /** The clock, in epoch ms (tests pass a fixed one). */
  now?: () => number
  /** The reward hook: called once when the round ends. */
  onReward?: RewardHook
  /** Called when the round ends, after the reward hook, to show the result. */
  onEnd?: (result: MinigameResult) => void
}

export interface MinigameRun {
  /** Stops the round if it is still going (the learner left); no reward is given. */
  stop(): void
  readonly ended: boolean
}

/**
 * Runs one round of `game` in `root`: a score line (a live region) above the game's
 * board. When the game calls `end`, the reward hook gets the result (once per round;
 * an error in it doesn't affect the game), then `onEnd` shows it.
 */
export function runMinigame({
  root,
  game,
  content,
  repo,
  base,
  cast,
  random = Math.random,
  now = Date.now,
  onReward,
  onEnd,
}: RunOptions): MinigameRun {
  const doc = root.ownerDocument
  let session: MinigameSession | void = undefined
  let ended = false
  let score = 0

  const scoreLine = doc.createElement('p')
  scoreLine.className = 'minigame-score'
  scoreLine.setAttribute('role', 'status')
  const board = doc.createElement('div')
  board.className = 'minigame-board'
  const showScore = () => {
    scoreLine.textContent = `Score: ${score}`
  }
  showScore()
  root.replaceChildren(scoreLine, board)

  const finish = () => {
    if (ended) return
    ended = true
    // The game should have stopped its own timers; stop it anyway so none outlive the round.
    session?.stop?.()
    const result: MinigameResult = { gameId: game.id, score, endedAt: now() }
    try {
      void Promise.resolve(onReward?.(result)).catch(() => {})
    } catch {
      // A failing reward hook must not break the end of the game.
    }
    onEnd?.(result)
  }

  const ctx: MinigameContext = {
    root: board,
    content,
    repo,
    base,
    cast,
    random,
    addScore(points) {
      if (ended || !Number.isFinite(points)) return
      score += points
      showScore()
    },
    get score() {
      return score
    },
    end: finish,
  }

  const run: MinigameRun = {
    stop() {
      if (ended) return
      ended = true
      session?.stop?.()
    },
    get ended() {
      return ended
    },
  }

  try {
    session = game.start(ctx)
    // A game that ended inside start() finished before its session existed.
    if (ended) session?.stop?.()
  } catch {
    ended = true
    const p = doc.createElement('p')
    p.textContent = 'This game couldn’t start.'
    root.replaceChildren(p)
  }
  return run
}
