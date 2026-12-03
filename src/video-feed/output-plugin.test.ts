import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { collectVideoFeed } from './output-plugin'
import { VideoFeedSchema } from './model'
import { feed, post } from './fixtures.test-support'

const root = fileURLToPath(new URL('../..', import.meta.url))
// Byte-for-byte comparison of the ~1 MB clips. toEqual walks Buffers element by element,
// which took seconds for ten clips and pushed this test past the timeout under load.
const digest = (bytes: Buffer | undefined) => bytes && createHash('sha256').update(bytes).digest('hex')

describe('published feed content', () => {
  it('ships exactly the ten rendered clips and reuses their original questions and bytes', () => {
    const output = collectVideoFeed(root)
    const authored = JSON.parse(readFileSync(`${root}/docs/feed/posts-001-020.json`, 'utf8'))
    expect(output.manifest.posts.map((p) => p.id)).toEqual([
      'feed-pilot-01', 'feed-post-02', 'feed-post-03', 'feed-post-04', 'feed-post-06',
      'feed-post-07', 'feed-post-10', 'feed-post-12', 'feed-post-14', 'feed-post-20',
    ])
    for (const [index, published] of output.manifest.posts.entries()) {
      expect(published.questions).toEqual(authored.posts.find((p: { id: string }) => p.id === published.id).questions)
      const shipped = output.videos.get(published.src)
      const source = readFileSync(output.sources[index])
      expect(shipped?.length).toBe(source.length)
      expect(digest(shipped)).toBe(digest(source))
      expect(published.width).toBe(published.height)
    }
    expect(output.manifest.posts.some((p) => p.id === 'feed-post-05')).toBe(false)
  })

  it('rejects duplicate IDs, missing questions, bad answer keys and nonsquare/unsafe assets', () => {
    for (const invalid of [
      { ...feed, posts: [post, post] },
      { ...feed, posts: [{ ...post, questions: post.questions.slice(0, 1) }] },
      { ...feed, posts: [{ ...post, questions: [{ ...post.questions[0], answerIndex: 99 }, post.questions[1]] }] },
      { ...feed, posts: [{ ...post, width: 1080 }] },
      { ...feed, posts: [{ ...post, src: '../docs/feed/video.mp4' }] },
    ]) expect(VideoFeedSchema.safeParse(invalid).success).toBe(false)
  })
})
