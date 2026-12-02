import type { FeedRepository } from './state'
import type { NewAttempt, SettingValue } from '../learner/repository'
import type { VideoFeed, VideoPost } from './model'

export const post: VideoPost = {
  id: 'feed-pilot-01', username: 'nico', caption: 'Eine Probe. 🎭',
  src: 'feed-videos/feed-pilot-01-123abc.mp4', width: 960, height: 960,
  durationSeconds: 11, bytes: 1000,
  questions: [
    { prompt: 'Where does Mira go?', choices: ['Left', 'Right', 'To the door', 'Downstage'], answerIndex: 2 },
    { prompt: 'What does she take?', choices: ['The chair', 'The letter', 'The score', 'Nothing'], answerIndex: 0 },
  ],
}
export const feed: VideoFeed = { schemaVersion: 1, posts: [post, { ...post, id: 'feed-post-02', username: 'mira' }] }

export function memoryRepo() {
  const settings = new Map<string, SettingValue>()
  const attempts: NewAttempt[] = []
  const repo: FeedRepository = {
    async getSetting(key) { return settings.get(key) },
    async setSetting(id, value) { settings.set(id, value); return { id, value, updatedAt: Date.now() } },
    async addAttempt(attempt) {
      attempts.push(attempt)
      return { ...attempt, id: `attempt-${attempts.length}`, updatedAt: Date.now() }
    },
  }
  return { repo, settings, attempts }
}
