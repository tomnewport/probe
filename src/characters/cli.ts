import { fileURLToPath } from 'node:url'
import { loadCast } from '../tts/cast'
import { formatBytes } from '../offline/audio-packs'
import { generateCharacterImages } from './generate'

const sheetsDir = fileURLToPath(new URL('../../docs/characters', import.meta.url))
const outDir = fileURLToPath(new URL('../../public/characters', import.meta.url))

/** `npm run characters`: regenerates `public/characters/` from the pose PNGs in `docs/characters/`. Commit the output. */
export async function main() {
  const written = await generateCharacterImages(loadCast(sheetsDir), sheetsDir, outDir)
  for (const { file, bytes } of written) console.log(`${file.padEnd(32)} ${formatBytes(bytes)}`)
  const total = written.reduce((n, w) => n + w.bytes, 0)
  console.log(`wrote ${written.length} images (${formatBytes(total)}) to public/characters/`)
}
