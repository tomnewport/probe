// Engraves every score excerpt in content/scores/ (MEI → SVG + bar/beat map) with Verovio.
// Runs as part of `npm run build`; `npm run engrave` runs it on its own. Commit the output.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { engrave } from '../src/score/engrave.ts'
import { excerptDirs, formatMap, MAP_FILE, SOURCE_FILE, SVG_FILE } from '../src/score/files.ts'
import { createToolkit } from '../src/score/toolkit.ts'

const contentRoot = fileURLToPath(new URL('../content/', import.meta.url))
const toolkit = await createToolkit()
for (const dir of excerptDirs(contentRoot)) {
  const { svg, map } = engrave(toolkit, readFileSync(join(contentRoot, dir, SOURCE_FILE), 'utf8'))
  writeFileSync(join(contentRoot, dir, SVG_FILE), svg)
  writeFileSync(join(contentRoot, dir, MAP_FILE), formatMap(map))
  console.log(`engraved ${dir}: ${map.bars.length} bars, ${map.rehearsalMarks.length} rehearsal marks, ${map.markings.length} markings`)
}
