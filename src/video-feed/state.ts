import type { LearnerRepository } from '../learner/repository'

export type FeedRepository = Pick<LearnerRepository, 'getSetting' | 'setSetting' | 'addAttempt'>
export interface PostState { availableAt: number; likedAt?: number }
const key = (id: string) => `video-feed.post.${id}`

export async function readPostState(repo: Pick<FeedRepository, 'getSetting'>, id: string): Promise<PostState> {
  const value = await repo.getSetting(key(id))
  if (value === undefined) return { availableAt: 0 }
  try {
    const state = JSON.parse(String(value)) as PostState
    if (!Number.isFinite(state.availableAt) || state.availableAt < 0 ||
      (state.likedAt !== undefined && (!Number.isFinite(state.likedAt) || state.likedAt < 0))) throw new Error()
    return state
  } catch { throw new Error('Video feed progress could not be read.') }
}

export async function writePostState(repo: FeedRepository, id: string, state: PostState): Promise<void> {
  await repo.setSetting(key(id), JSON.stringify(state))
}

/** Lock across tabs when supported, so simultaneous answers cannot earn a second like. */
async function locked<T>(id: string, work: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks
  return locks ? locks.request(`probe-video-feed:${id}`, work) : work()
}

/** Reserve before playback. Leaving/reloading mid-post retains the same cooldown. */
export function reservePost(repo: FeedRepository, id: string, now: number, cooldownMs: number): Promise<PostState | null> {
  return locked(id, async () => {
    const state = await readPostState(repo, id)
    if (state.likedAt !== undefined || state.availableAt > now) return null
    const reserved = { availableAt: now + cooldownMs }
    await writePostState(repo, id, reserved)
    return reserved
  })
}

export function likePost(repo: FeedRepository, id: string, at: number): Promise<boolean> {
  return locked(id, async () => {
    const current = await readPostState(repo, id)
    if (current.likedAt !== undefined) return false
    await writePostState(repo, id, { availableAt: 0, likedAt: at })
    return true
  })
}

export function deferPost(repo: FeedRepository, id: string, availableAt: number): Promise<void> {
  return locked(id, async () => {
    const state = await readPostState(repo, id)
    if (state.likedAt === undefined) await writePostState(repo, id, { availableAt })
  })
}

export function releasePost(repo: FeedRepository, id: string, reservation: number): Promise<void> {
  return locked(id, async () => {
    const state = await readPostState(repo, id)
    if (state.likedAt === undefined && state.availableAt === reservation) {
      await writePostState(repo, id, { availableAt: 0 })
    }
  })
}
