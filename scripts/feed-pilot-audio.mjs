// Generates one feed pilot using the existing cast and Google TTS implementation.
import { runnerImport } from 'vite'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = process.cwd()
const { module: castModule } = await runnerImport('/src/tts/cast.ts', { configFile: false, logLevel: 'error' })
const { module: google } = await runnerImport('/src/tts/google.ts', { configFile: false, logLevel: 'error' })
const { module: cli } = await runnerImport('/src/tts/cli.ts', { configFile: false, logLevel: 'error' })
const pilot = JSON.parse(readFileSync(join(root, 'docs/feed/pilot-01.json'), 'utf8'))
const cast = castModule.loadCast(join(root, 'docs/characters'))
if (pilot.id !== 'feed-pilot-01' || pilot.lines.length !== 3) throw new Error('Unexpected pilot or line count')
const turns = pilot.lines.map((line, index) => {
  const character = cast.find((c) => c.characterId === line.characterId)
  if (!character || !line.de?.trim()) throw new Error('Missing cast member or dialogue at turn ' + (index + 1))
  return { ...line, voice: character.voice, turn: index + 1 }
})
// All speaker and voice validation happens before authenticating or spending TTS quota.
for (const turn of turns) console.log('Turn ' + turn.turn + ': ' + turn.characterId + ' / ' + turn.voice.name + ': ' + turn.de)
if (!process.argv.includes('--plan')) {
  const output = resolve(root, 'docs/feed/pilot-01/audio')
  mkdirSync(output, { recursive: true })
  const headers = await google.authHeaders(process.env.GCP_TTS_KEY ?? '', fetch)
  if (process.argv.includes('--raw')) {
    const manifest = { id: pilot.id, format: 'raw-gcp-wav', dialogue: [] }
    for (const turn of turns) {
      const file = String(turn.turn).padStart(2, '0') + '-' + turn.characterId + '.wav'
      const wav = await google.synthesize(turn.de, turn.voice, headers, fetch)
      writeFileSync(join(output, file), wav)
      manifest.dialogue.push({ ...turn, file })
    }
    writeFileSync(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    console.log('Generated three raw WAVs with the exact cast voices')
    process.exit(0)
  }
  const command = (bin, args) => {
    const result = spawnSync(bin, args, { maxBuffer: 32 * 1024 * 1024 })
    if (result.error || result.status !== 0) throw new Error(bin + ' failed: ' + (result.error?.message ?? result.stderr.toString()))
    return result.stdout.toString()
  }
  const duration = (file) => Number(command('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file]).trim())
  const manifest = { id: pilot.id, dialogue: [], gapSeconds: 0.3, masterWav: 'dialogue.wav', masterMp3: 'dialogue.mp3' }
  let cursor = 0
  const segments = []
  for (const turn of turns) {
    const basename = String(turn.turn).padStart(2, '0') + '-' + turn.characterId
    const wav = await google.synthesize(turn.de, turn.voice, headers, fetch)
    const mp3Path = join(output, basename + '.mp3')
    writeFileSync(mp3Path, cli.encodeMp3(wav, basename))
    const speechSeconds = duration(mp3Path)
    const gapSeconds = turn.turn === turns.length ? 0.5 : manifest.gapSeconds
    const segmentName = basename + '.wav'
    const segmentPath = join(output, segmentName)
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', mp3Path, '-af', 'apad=pad_dur=' + gapSeconds, '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', '-y', segmentPath])
    const segmentSeconds = duration(segmentPath)
    manifest.dialogue.push({ ...turn, file: basename + '.mp3', startSeconds: cursor, speechSeconds, segmentSeconds })
    cursor += segmentSeconds
    segments.push("file '" + segmentName + "'")
  }
  const concatPath = join(output, 'segments.txt')
  writeFileSync(concatPath, segments.join('\n') + '\n')
  const masterWav = join(output, manifest.masterWav)
  command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', concatPath, '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', '-y', masterWav])
  manifest.durationSeconds = duration(masterWav)
  writeFileSync(join(output, manifest.masterMp3), cli.encodeMp3(readFileSync(masterWav), pilot.id))
  manifest.sha256 = createHash('sha256').update(readFileSync(masterWav)).digest('hex')
  if (!Number.isFinite(manifest.durationSeconds) || manifest.durationSeconds <= 0 || manifest.durationSeconds > 30) throw new Error('Pilot dialogue duration must be within 30 seconds')
  writeFileSync(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  console.log('Generated three turns with their exact assigned voices; master duration ' + manifest.durationSeconds.toFixed(3) + ' seconds')
}
