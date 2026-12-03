import type { Plugin } from 'vite'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkManifest, type MediaEntry, type MediaManifest } from './manifest'
import { MANIFEST_FILE, planFromRepo } from './repo'

/** The committed media manifest (`src/media/manifest.json`), read from disk for the build. */
export const readMediaManifest = (root: string) => JSON.parse(readFileSync(join(root, MANIFEST_FILE), 'utf8')) as MediaManifest

/** The fallback scene's video and poster, precached so the checkpoint has a scene offline. */
export function fallbackSceneFiles(manifest: MediaManifest): string[] {
  const scene = manifest.entries.find((e: MediaEntry) => e.id === manifest.fallbackScene && e.family === 'scene')
  if (!scene) throw new Error(`media manifest: fallback scene "${manifest.fallbackScene}" is missing; run \`npm run media\``)
  return [scene.src, scene.poster]
}

/**
 * Fails the build if `docs/animations/runtime-selection.json` selects an id with no metadata or a
 * character not in the cast, or if the committed web copies and manifest don't match it. Needs no
 * ffmpeg: it reads JSON and checks that files exist.
 */
export function mediaValidation(root: string): Plugin {
  return {
    name: 'probe-media-validation',
    buildStart() {
      let errors: string[]
      try {
        const { selection, items } = planFromRepo(root)
        errors = checkManifest(readMediaManifest(root), selection, items, (path) => existsSync(join(root, 'public', path)))
      } catch (e) {
        errors = [e instanceof Error ? e.message : String(e)]
      }
      if (errors.length) this.error(`Character media:\n${errors.map((e) => `  - ${e}`).join('\n')}`)
    },
  }
}
