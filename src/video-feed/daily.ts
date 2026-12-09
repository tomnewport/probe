import { dateSeed, pickRandomGame, seededRandom } from '../minigames/random'
import type { VideoPost } from './model'
import type { FeedRepository, PostState } from './state'

/** Where the day's video is kept, so the pick holds all day once it has been played (#161). */
export const DAILY_VIDEO_KEY = 'video-feed.today'

/** The day's video: the post picked for `day` (a date seed), and how it went once answered. */
export interface DailyVideo {
  day: number
  postId: string
  outcome?: 'liked' | 'missed'
}

// Seeds the day's video apart from the bonus game and the Speed drill.
const VIDEO_SEED = 0x71de0

/** The random source for the day's pick at `at`: the same all day, so the pick is too. */
export const dailyRandom = (at: number) => seededRandom(dateSeed(at) ^ VIDEO_SEED)

/** A post that can be offered: not liked, and not cooling down at `at`. */
export const isOpen = (state: PostState | undefined, at: number) =>
  !state || (state.likedAt === undefined && state.availableAt <= at)

/**
 * The day's video: one of the posts that are neither liked nor cooling down, picked with `random`
 * (seeded by the date, so the same all day). Null when there is none: the learner is all caught up.
 */
export function pickDailyPost<P extends Pick<VideoPost, 'id'>>(
  posts: readonly P[],
  states: ReadonlyMap<string, PostState>,
  at: number,
  random: () => number,
): P | null {
  return pickRandomGame(posts.filter((p) => isOpen(states.get(p.id), at)), random)
}

/** The stored day's video for `day`, or undefined for another day or none. */
export async function readDailyVideo(repo: Pick<FeedRepository, 'getSetting'>, day: number): Promise<DailyVideo | undefined> {
  const value = await repo.getSetting(DAILY_VIDEO_KEY)
  if (typeof value !== 'string') return undefined
  try {
    const record = JSON.parse(value) as DailyVideo
    return record.day === day && typeof record.postId === 'string' ? record : undefined
  } catch {
    return undefined
  }
}

export async function writeDailyVideo(repo: Pick<FeedRepository, 'setSetting'>, record: DailyVideo): Promise<void> {
  await repo.setSetting(DAILY_VIDEO_KEY, JSON.stringify(record))
}
