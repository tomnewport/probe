import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadCast } from '../tts/cast'
import { planMedia, type RuntimeSelection } from './manifest'

/** Reading the animation selection from the repository. Node only, but no ffmpeg or sharp, so the build can use it. */

export const SELECTION_FILE = 'docs/animations/runtime-selection.json'
export const MANIFEST_FILE = 'src/media/manifest.json'

export const loadSelection = (root: string) => JSON.parse(readFileSync(join(root, SELECTION_FILE), 'utf8')) as RuntimeSelection

/** Reads a master's metadata, relative to the repository root; undefined if missing or not JSON. */
export const metadataReader = (root: string) => (path: string): unknown => {
  try {
    return JSON.parse(readFileSync(join(root, path), 'utf8'))
  } catch {
    return undefined
  }
}

/** The selection checked against metadata and the cast in `docs/characters` (throws on any problem). */
export function planFromRepo(root: string) {
  const selection = loadSelection(root)
  const { items, errors } = planMedia(selection, metadataReader(root), loadCast(join(root, 'docs/characters')))
  if (errors.length) throw new Error(`Invalid ${SELECTION_FILE}:\n${errors.map((e) => `  - ${e}`).join('\n')}`)
  return { selection, items }
}
