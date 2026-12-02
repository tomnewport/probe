import { afterEach, describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { openLearnerRepository } from '../learner/idb'
import type { LearnerRepository } from '../learner/repository'
import { createBackup, parseBackup, serializeBackup } from '../learner/backup'
import { deferPost, likePost, readPostState, reservePost } from './state'

const opened: LearnerRepository[] = []
afterEach(() => { for (const repo of opened) repo.close(); opened.length = 0 })

describe('feed progress through the learner repository', () => {
  it('preserves likes, cooldown and question attempts after reopening and in progress exports', async () => {
    const factory = new IDBFactory()
    const open = async () => {
      const repo = await openLearnerRepository({ factory, name: 'feed-state', newId: () => 'answer-1' })
      opened.push(repo)
      return repo
    }
    const repo = await open()
    expect(await reservePost(repo, 'one', 100, 1000)).toEqual({ availableAt: 1100 })
    expect(await reservePost(repo, 'one', 101, 1000)).toBeNull()
    await deferPost(repo, 'one', 2000)
    await repo.addAttempt({ itemId: 'one#q1', exerciseType: 'video-feed-listening', correct: false, answer: 'timeout', responseMs: 8000, at: 100 })
    expect(await likePost(repo, 'two', 100)).toBe(true)
    expect(await likePost(repo, 'two', 200)).toBe(false)
    repo.close()
    const reopened = await open()
    expect(await readPostState(reopened, 'one')).toEqual({ availableAt: 2000 })
    expect(await readPostState(reopened, 'two')).toEqual({ availableAt: 0, likedAt: 100 })
    expect(await reopened.listAttempts()).toHaveLength(1)
    expect(await reservePost(reopened, 'one', 2000, 1000)).toEqual({ availableAt: 3000 })
    expect(await reservePost(reopened, 'two', 3000, 1000)).toBeNull()
    const parsed = parseBackup(serializeBackup(await createBackup(reopened, 100)))
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.backup.records.settings).toHaveLength(2)
      expect(parsed.backup.records.attempts).toHaveLength(1)
    }
  })
})
