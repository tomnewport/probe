import { readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import type { ScoreMap } from './map.ts'

/**
 * Excerpt layout in the content folder: `scores/<name>/excerpt.mei` is the source,
 * and the pipeline writes `excerpt.svg` and `map.json` next to it. The content
 * bundle's score record points at those outputs (`svg`, `map`) and records the
 * excerpt's source and rights.
 */
export const SCORES_DIR = 'scores'
export const SOURCE_FILE = 'excerpt.mei'
export const SVG_FILE = 'excerpt.svg'
export const MAP_FILE = 'map.json'

/** Content-relative folders (e.g. `scores/abendlied`) of every excerpt with an MEI source. */
export function excerptDirs(contentRoot: string): string[] {
  const dir = join(contentRoot, SCORES_DIR)
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, SOURCE_FILE)))
    .map((d) => `${SCORES_DIR}/${d.name}`)
    .sort()
}

/** JSON for a map file: readable, with each box and each list of bar numbers kept on one line. */
export function formatMap(map: ScoreMap): string {
  return `${JSON.stringify(map, null, 2)
    .replace(/\[\s+([-\d.]+),\s+([-\d.]+),\s+([-\d.]+),\s+([-\d.]+)\s+\]/g, '[$1, $2, $3, $4]')
    .replace(/\[\s+("[^"\n]*"(?:,\s+"[^"\n]*")*)\s+\]/g, (_, items: string) => `[${items.split(/,\s+/).join(', ')}]`)}\n`
}
