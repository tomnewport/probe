import { fileURLToPath } from 'node:url'
import { formatBytes } from '../offline/audio-packs'
import { generateMedia } from './generate'

const root = fileURLToPath(new URL('../..', import.meta.url))

/** `npm run media`: rebuilds `public/media/` and `src/media/manifest.json` from `docs/animations/runtime-selection.json`. Commit the output. */
export async function main() {
  const written = await generateMedia(root)
  for (const { file, bytes } of written) console.log(`${file.padEnd(56)} ${formatBytes(bytes)}`)
  const total = written.reduce((n, w) => n + w.bytes, 0)
  console.log(`wrote ${written.length} files (${formatBytes(total)}) to public/media/ and src/media/manifest.json`)
}
