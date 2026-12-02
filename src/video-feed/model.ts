import { z } from 'zod/mini'

const Text = z.string().check(z.minLength(1))
const Question = z.object({
  prompt: Text,
  choices: z.array(Text).check(z.minLength(2), z.maxLength(6)),
  answerIndex: z.int().check(z.gte(0)),
}).check(z.refine((q) => q.answerIndex < q.choices.length && new Set(q.choices).size === q.choices.length))

/** Shared by the feed and lesson exercises. The authored answer key is never rendered. */
export const VideoPostSchema = z.object({
  id: Text,
  username: Text,
  caption: Text,
  src: z.string().check(z.regex(/^feed-videos\/[a-z0-9-]+\.mp4$/)),
  poster: z.optional(z.string().check(z.regex(/^feed-posters\/[a-z0-9-]+\.webp$/))),
  width: z.int().check(z.gt(0)),
  height: z.int().check(z.gt(0)),
  durationSeconds: z.number().check(z.gt(0)),
  bytes: z.int().check(z.gt(0)),
  questions: z.tuple([Question, Question]),
}).check(z.refine((p) => p.width === p.height))

export const VideoFeedSchema = z.object({
  schemaVersion: z.literal(1),
  posts: z.array(VideoPostSchema),
}).check(z.refine((feed) => new Set(feed.posts.map((p) => p.id)).size === feed.posts.length))

export type VideoPost = z.infer<typeof VideoPostSchema>
export type VideoFeed = z.infer<typeof VideoFeedSchema>

export async function loadVideoFeed(base: string, fetchFn: typeof fetch = fetch): Promise<VideoFeed> {
  const response = await fetchFn(`${base}content/video-feed.json`)
  if (!response.ok) throw new Error('Video posts are unavailable.')
  return VideoFeedSchema.parse(await response.json())
}
