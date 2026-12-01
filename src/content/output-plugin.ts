import type { Plugin } from 'vite'
import { readFileSync, statSync } from 'node:fs'
import { dirname, relative, resolve, isAbsolute } from 'node:path'
import { loadContentFile } from './validate'
import { buildPackManifest, contentUrl } from './packs'
import { loadCast } from '../tts/cast'
import { applyGeneratedAudio, FALLBACK_VOICES, planClips } from '../tts/plan'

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

/** Default cast location: `docs/characters` next to the content folder. */
const defaultCastDir = (file: string) => resolve(dirname(file), '../docs/characters')

/**
 * Collects every file the app needs from the content folder, keyed by URL relative to the app
 * base. Generated TTS clips in `content/tts/` (see `src/tts/`) are attached to the records that
 * need them; `recorded` audio always takes precedence.
 */
export function collectContentOutput(file: string, castDir = defaultCastDir(file)) {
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
  const json = new Map<string, string>([
    ['content/bundle.json', JSON.stringify(bundle)],
    ['content/packs.json', JSON.stringify(manifest)],
  ])
  return { json, audioPaths, missing }
}

/**
 * Emits the content bundle, the audio pack manifest and the audio files into the build
 * (and serves them from the dev server). JSON is precached by the service worker; audio
 * is only cached when the learner downloads a pack.
 */
export function contentOutput(file: string, castDir?: string): Plugin {
  let base = '/'
  return {
    name: 'probe:content-output',
    configResolved(config) {
      base = config.base
    },
    generateBundle() {
      const { json, audioPaths, missing } = collectContentOutput(file, castDir)
      for (const f of missing) this.warn(`audio file not found, left out of its pack: ${f}`)
      for (const [fileName, source] of json) this.emitFile({ type: 'asset', fileName, source })
      for (const [fileName, path] of audioPaths) this.emitFile({ type: 'asset', fileName, source: readFileSync(path) })
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? ''
        if (!path.startsWith(`${base}content/`)) return next()
        const key = decodeURIComponent(path.slice(base.length))
        const { json, audioPaths } = collectContentOutput(file, castDir)
        if (json.has(key)) {
          res.setHeader('Content-Type', 'application/json')
          return res.end(json.get(key))
        }
        const audio = audioPaths.get(key)
        if (audio) return res.end(readFileSync(audio))
        next()
      })
    },
  }
}
