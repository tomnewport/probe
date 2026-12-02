// Developer-run only. Builds never need ffmpeg; these small preview frames are committed.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = fileURLToPath(new URL('..', import.meta.url))
const manifest = JSON.parse(readFileSync(resolve(root, 'docs/feed/media-manifest.json'), 'utf8'))
const output = resolve(root, 'public/feed-posters')
mkdirSync(output, { recursive: true })
const keep = new Set()
for (const post of manifest.posts) {
  const source = resolve(root, post.video)
  const hash = createHash('sha256').update(readFileSync(source)).digest('hex').slice(0, 12)
  const name = `${post.id}-${hash}.webp`
  keep.add(name)
  const target = resolve(output, name)
  const result = spawnSync('ffmpeg', [
    '-v', 'error', '-ss', '0.1', '-i', source, '-frames:v', '1',
    '-vf', 'scale=480:480', '-quality', '75', '-y', target,
  ], { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(result.stderr || String(result.error))
  if (statSync(target).size > 60_000) throw new Error(`Feed poster exceeds 60 KB: ${name}`)
  console.log(`${name}: ${statSync(target).size} bytes`)
}
for (const name of readdirSync(output)) {
  if (name.endsWith('.webp') && !keep.has(name)) rmSync(resolve(output, name))
}
