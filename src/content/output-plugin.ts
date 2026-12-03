import type { Plugin } from 'vite'
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { dirname, relative, resolve, isAbsolute } from 'node:path'
import { defaultCastDir, loadContentFile } from './validate'
import { buildPackManifest, contentUrl, withAvailableAudio } from './packs'
import { appCast, loadCast } from '../tts/cast'
import { applyGeneratedAudio, FALLBACK_VOICES, planClips } from '../tts/plan'
import { ScoreMap } from '../score/map'

/** Resolves a content-relative path, refusing paths that escape the content root. */
function resolveContentFile(root: string, file: string): string | undefined {
  const path = resolve(root, file)
  const rel = relative(root, path)
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? path : undefined
}

const isFile = (path: string | undefined) => {
  try {
    return path !== undefined && statSync(path).isFile()
  } catch {
    return false
  }
}

/**
 * A short content hash of a file in the public folder (e.g. a character image), or undefined if
 * it doesn't exist. Used as the image's `?v=` so a regenerated image gets a new URL.
 */
export function publicFileVersion(publicDir: string, path: string): string | undefined {
  const file = resolveContentFile(publicDir, path)
  if (!isFile(file)) return undefined
  return createHash('sha256').update(readFileSync(file!)).digest('hex').slice(0, 8)
}

/**
 * Collects every file the app needs from the content folder, keyed by URL relative to the app
 * base. Generated TTS clips in `content/tts/` (see `src/tts/`) are attached to the records that
 * need them; `recorded` audio always takes precedence. Character image URLs in `content/cast.json`
 * carry a content hash of the file in `publicDir` (none if `publicDir` is not given).
 */
export function collectContentOutput(file: string, castDir = defaultCastDir(file), publicDir?: string) {
  const root = dirname(file)
  const cast = loadCast(castDir, FALLBACK_VOICES.map((v) => v.name))
  const authored = loadContentFile(file)
  const bundle = applyGeneratedAudio(authored, planClips(authored, cast), (f) => isFile(resolveContentFile(root, f)))
  const audioPaths = new Map<string, string>()
  const { manifest, missing } = buildPackManifest(bundle, (f) => {
    const path = resolveContentFile(root, f)
    if (!path) return undefined
    try {
      const stat = statSync(path)
      if (!stat.isFile()) return undefined
      audioPaths.set(contentUrl(f), path)
      return stat.size
    } catch {
      return undefined
    }
  })
  // Spoken lines (e.g. a minigame's calls and directions) aren't in any track's pack. Their
  // clips are emitted too, and the game keeps each one in the audio cache once it has played
  // (`keepInAudioCache`).
  const lineAudio = new Set(bundle.lines.map((l) => l.audioId))
  for (const clip of bundle.audio) {
    if (!lineAudio.has(clip.id)) continue
    const path = resolveContentFile(root, clip.file)
    if (isFile(path)) audioPaths.set(contentUrl(clip.file), path!)
  }
  // The app's bundle only lists clips that are emitted, so a clip whose file is missing is
  // spoken with speech synthesis rather than requested (and failing) online or offline.
  const emitted = withAvailableAudio(bundle, (f) => audioPaths.has(contentUrl(f)))
  // Every clip dropped that way is reported, not only those in a pack, so missing audio stays visible.
  const packMissing = new Set(missing)
  const dropped = [...new Set(bundle.audio.map((c) => c.file))].filter(
    (f) => !audioPaths.has(contentUrl(f)) && !packMissing.has(f),
  )
  const json = new Map<string, string>([
    ['content/bundle.json', JSON.stringify(emitted)],
    ['content/packs.json', JSON.stringify(manifest)],
  ])
  // Engraved score excerpts (SVG + bar/beat map) are small and precached with the content.
  // A missing file or an invalid map fails the build: a drill can't run without them.
  const svgPaths = new Map<string, string>()
  bundle.scores.forEach((score, i) => {
    const read = (key: 'svg' | 'map') => {
      const f = score[key]
      if (f === undefined) return undefined
      const path = resolveContentFile(root, f)
      try {
        if (path && statSync(path).isFile()) return { url: contentUrl(f), path }
      } catch {
        // reported below
      }
      throw new Error(`scores.${i}.${key}: file not found in the content folder: ${f}`)
    }
    const svg = read('svg')
    if (svg) svgPaths.set(svg.url, svg.path)
    const map = read('map')
    if (map) {
      let data: unknown
      try {
        data = JSON.parse(readFileSync(map.path, 'utf8'))
      } catch (e) {
        throw new Error(`scores.${i}.map: invalid JSON in ${score.map}: ${(e as Error).message}`)
      }
      const parsed = ScoreMap.safeParse(data)
      if (!parsed.success) throw new Error(`scores.${i}.map: invalid score map ${score.map}: ${parsed.error.message}`)
      // Marking cards are tapped on the map's boxes, so each must name a marking in the map.
      const marked = new Set(parsed.data.markings.map((m) => m.id))
      score.markings?.forEach((m, j) => {
        if (!marked.has(m.markingId)) {
          throw new Error(`scores.${i}.markings.${j}.markingId: no marking "${m.markingId}" in ${score.map}`)
        }
      })
      json.set(map.url, JSON.stringify(parsed.data))
    }
  })
  // The validated cast (names, roles, aliases, voices, poses, image paths and alt text), for showing who speaks.
  json.set('content/cast.json', JSON.stringify(appCast(cast, publicDir ? (p) => publicFileVersion(publicDir, p) : undefined)))
  return { json, audioPaths, svgPaths, missing, dropped }
}

/**
 * Emits the content bundle, the audio pack manifest, the cast, the engraved score excerpts and the audio files into the build
 * (and serves them from the dev server). JSON is precached by the service worker; audio
 * is only cached when the learner downloads a pack.
 */
export function contentOutput(file: string, castDir?: string): Plugin {
  let base = '/'
  let publicDir: string | undefined
  return {
    name: 'probe:content-output',
    configResolved(config) {
      base = config.base
      publicDir = config.publicDir || undefined
    },
    generateBundle() {
      const { json, audioPaths, svgPaths, missing, dropped } = collectContentOutput(file, castDir, publicDir)
      for (const f of missing) this.warn(`audio file not found, left out of its pack: ${f}`)
      for (const f of dropped) this.warn(`audio file not found, left out of the bundle (spoken instead): ${f}`)
      for (const [fileName, source] of json) this.emitFile({ type: 'asset', fileName, source })
      for (const [fileName, path] of svgPaths) this.emitFile({ type: 'asset', fileName, source: readFileSync(path, 'utf8') })
      for (const [fileName, path] of audioPaths) this.emitFile({ type: 'asset', fileName, source: readFileSync(path) })
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? ''
        if (!path.startsWith(`${base}content/`)) return next()
        const key = decodeURIComponent(path.slice(base.length))
        const { json, audioPaths, svgPaths } = collectContentOutput(file, castDir, publicDir)
        if (json.has(key)) {
          res.setHeader('Content-Type', 'application/json')
          return res.end(json.get(key))
        }
        const svg = svgPaths.get(key)
        if (svg) {
          res.setHeader('Content-Type', 'image/svg+xml')
          return res.end(readFileSync(svg))
        }
        const audio = audioPaths.get(key)
        if (audio) return res.end(readFileSync(audio))
        next()
      })
    },
  }
}
