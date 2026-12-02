import type { Plugin } from 'vite'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'
import { VideoFeedSchema } from './model'

/** Join the single authoring source to published video entries; queued audio is never playable. */
export function collectVideoFeed(root: string) {
  const definitions = JSON.parse(readFileSync(resolve(root, 'docs/feed/posts-001-020.json'), 'utf8'))
  const media = JSON.parse(readFileSync(resolve(root, 'docs/feed/media-manifest.json'), 'utf8'))
  if (media.schemaVersion !== 1 || media.ratio !== '1:1') throw new Error('Unsupported feed media manifest')
  const byId = new Map<string, { id: string; username: string; caption: string; questions: unknown }>()
  for (const post of definitions.posts) {
    if (!post.id || byId.has(post.id)) throw new Error(`Duplicate/missing feed definition id: ${post.id}`)
    byId.set(post.id, post)
  }
  const videos = new Map<string, Buffer>()
  const sources: string[] = []
  const posts = media.posts.map((entry: { id: string; video: string; width: number; height: number; durationSeconds: number; bytes: number }) => {
    const definition = byId.get(entry.id)
    if (!definition) throw new Error(`Missing feed definition: ${entry.id}`)
    const path = resolve(root, entry.video)
    const rel = relative(resolve(root, 'docs/feed'), path)
    if (!rel || rel.startsWith('..') || isAbsolute(rel) || !path.endsWith('.mp4')) throw new Error(`Invalid feed video: ${entry.video}`)
    const source = readFileSync(path) // Missing published media fails the build.
    if (source.length !== entry.bytes) throw new Error(`Feed video size differs from manifest: ${entry.id}`)
    const hash = createHash('sha256').update(source).digest('hex').slice(0, 12)
    const src = `feed-videos/${entry.id}-${hash}.mp4`
    const poster = `feed-posters/${entry.id}-${hash}.webp`
    // Generated once from this exact video with npm run feed-posters; builds just copy it.
    const posterFile = resolve(root, 'public', poster)
    if (readFileSync(posterFile).length > 60_000) throw new Error(`Feed poster exceeds 60 KB: ${entry.id}`)
    videos.set(src, source)
    sources.push(path)
    return { ...definition, src, poster, width: entry.width, height: entry.height, durationSeconds: entry.durationSeconds, bytes: source.length }
  })
  return { manifest: VideoFeedSchema.parse({ schemaVersion: 1, posts }), videos, sources }
}

/** Small metadata is precached; the unchanged assigned-voice MP4s are fetched on demand. */
export function videoFeedOutput(root: string): Plugin {
  let base = '/'
  return {
    name: 'probe:video-feed',
    configResolved(config) { base = config.base },
    buildStart() {
      const { sources } = collectVideoFeed(root)
      for (const file of ['docs/feed/posts-001-020.json', 'docs/feed/media-manifest.json', ...sources]) {
        this.addWatchFile(resolve(root, file))
      }
    },
    generateBundle() {
      const { manifest, videos } = collectVideoFeed(root)
      this.emitFile({ type: 'asset', fileName: 'content/video-feed.json', source: JSON.stringify(manifest) })
      for (const [fileName, source] of videos) this.emitFile({ type: 'asset', fileName, source })
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0]
        if (path !== `${base}content/video-feed.json` && !path?.startsWith(`${base}feed-videos/`)) return next()
        const { manifest, videos } = collectVideoFeed(root)
        if (path === `${base}content/video-feed.json`) {
          res.setHeader('Content-Type', 'application/json')
          return res.end(JSON.stringify(manifest))
        }
        const video = videos.get(path!.slice(base.length))
        if (!video) return next()
        res.setHeader('Content-Type', 'video/mp4')
        res.setHeader('Content-Length', video.length)
        res.end(video)
      })
    },
  }
}
