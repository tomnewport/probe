// Manifest-driven raw GCP audio generation. Credentials stay in Actions.
import { runnerImport } from 'vite'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const option = (flag, fallback) => { const i = args.indexOf(flag); return i < 0 ? fallback : args[i + 1] }
const selection = option('--posts', '2-20')
if (!/^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/.test(selection)) throw new Error('Use post numbers/ranges such as 2-8,10')
const selected = new Set()
for (const part of selection.split(',')) {
  const [first, second] = part.split('-').map(Number)
  const end = second ?? first
  if (first < 1 || end > 20 || end < first) throw new Error('Post range must be within 1-20')
  for (let n = first; n <= end; n++) selected.add(n)
}
const root = process.cwd()
const outRoot = resolve(option('--output', 'feed-batch-audio'))
const data = JSON.parse(readFileSync(join(root, 'docs/feed/posts-001-020.json'), 'utf8'))
const { module: castModule } = await runnerImport('/src/tts/cast.ts', { configFile: false, logLevel: 'error' })
const { module: google } = await runnerImport('/src/tts/google.ts', { configFile: false, logLevel: 'error' })
const cast = castModule.loadCast(join(root, 'docs/characters'))
const posts = data.posts.filter(post => selected.has(post.number))
if (posts.length !== selected.size) throw new Error('Not every selected post is present')
const plans = posts.map(post => ({
  post,
  turns: post.lines.map((line, index) => {
    const character = cast.find(member => member.characterId === line.characterId)
    if (!character || !line.de?.trim()) throw new Error('Invalid speaker/text in post ' + post.number)
    const voice = character.voice
    const key = createHash('sha256').update(JSON.stringify({ de: line.de, voice, encoding: 'LINEAR16' })).digest('hex')
    return { ...line, voice, turn: index + 1, key, file: String(index + 1).padStart(2, '0') + '-' + line.characterId + '.wav' }
  }),
}))
console.log('Validated ' + plans.length + ' posts / ' + plans.reduce((n, p) => n + p.turns.length, 0) + ' turns against the canonical cast')
if (!args.includes('--plan')) {
  let headers
  for (const { post, turns } of plans) {
    const number = String(post.number).padStart(2, '0')
    const cacheDir = join(root, post.basePath, 'audio')
    let cache
    try { cache = JSON.parse(readFileSync(join(cacheDir, 'manifest.json'), 'utf8')) } catch {}
    const out = join(outRoot, number, 'audio')
    mkdirSync(out, { recursive: true })
    let reused = 0
    for (const turn of turns) {
      const cached = cache?.dialogue?.find(line => line.key === turn.key)
      let wav
      if (cached && existsSync(join(cacheDir, cached.file))) {
        wav = readFileSync(join(cacheDir, cached.file))
        reused++
      } else {
        headers ??= await google.authHeaders(process.env.GCP_TTS_KEY ?? '', fetch)
        wav = await google.synthesize(turn.de, turn.voice, headers, fetch)
      }
      if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') throw new Error('Invalid GCP WAV for post ' + post.number)
      writeFileSync(join(out, turn.file), wav)
    }
    const manifest = { schemaVersion: 1, id: post.id, number: post.number, sourceCommit: process.env.GITHUB_SHA ?? 'local', format: 'raw-gcp-wav', dialogue: turns }
    writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    console.log('Post ' + number + ': ' + turns.length + ' exact cast-voice turns (' + reused + ' reused)')
  }
}
