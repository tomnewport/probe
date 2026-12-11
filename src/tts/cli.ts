import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { loadContentFile } from '../content/validate'
import { loadCast, type Voice } from './cast'
import { generate, missingClips } from './generate'
import { authHeaders, synthesize, type FetchLike } from './google'
import { LEARNER_VOICE, planClips, RESERVED_VOICES, ROLE_VOICES, SYNTHESIS, type ClipRequest } from './plan'

/**
 * `npm run tts` (CI only: needs `GCP_TTS_KEY` and ffmpeg when anything must be synthesised).
 *   npm run tts                     generate missing clips into content/tts/
 *   npm run tts -- --plan           report what would be synthesised; no credential, no API calls
 *   npm run tts -- --audition DIR   synthesise every cast member's audition line, and a line for the
 *                                   learner and each uncast role (ROLE_VOICES), into DIR
 */

const ffmpeg = (cmd: string, args: string[], input?: Uint8Array) => {
  const r = spawnSync(cmd, args, { input, maxBuffer: 64 * 1024 * 1024 })
  if (r.error) throw new Error(`${cmd} is not available: ${r.error.message}`)
  if (r.status !== 0) throw new Error(`${cmd} failed: ${r.stderr.toString().trim()}`)
  return r
}

/** Loudness-normalises Google's LINEAR16 audio and encodes it as mono MP3, then checks the result with ffprobe. */
export function encodeMp3(wav: Uint8Array, label: string): Buffer {
  const { encoder } = SYNTHESIS
  const dir = mkdtempSync(join(tmpdir(), 'probe-tts-'))
  try {
    const out = join(dir, 'clip.mp3')
    ffmpeg('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-f', 'wav', '-i', 'pipe:0',
      '-af', `loudnorm=${encoder.loudnorm}`, '-ar', String(encoder.sampleRate), '-ac', String(encoder.channels),
      '-c:a', 'libmp3lame', '-b:a', encoder.bitrate, '-map_metadata', '-1', '-y', out,
    ], wav)
    const probe = JSON.parse(
      ffmpeg('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name,channels,sample_rate,bit_rate', '-of', 'json', out]).stdout.toString(),
    ) as { streams: { codec_name: string; channels: number; sample_rate: string; bit_rate: string }[] }
    const s = probe.streams[0]
    if (!s || s.codec_name !== encoder.codec || s.channels !== encoder.channels || s.sample_rate !== String(encoder.sampleRate) || s.bit_rate !== String(parseInt(encoder.bitrate) * 1000)) {
      throw new Error(`${label}: encoded clip is not mono ${encoder.codec} at ${encoder.sampleRate} Hz / ${encoder.bitrate}: ${JSON.stringify(s)}`)
    }
    return readFileSync(out)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Integrated loudness (LUFS) of an encoded clip, for the audition report. */
function loudness(mp3: Uint8Array): string {
  const r = ffmpeg('ffmpeg', ['-hide_banner', '-nostats', '-f', 'mp3', '-i', 'pipe:0', '-af', 'ebur128', '-f', 'null', '-'], mp3)
  return /I:\s+(-?[\d.]+) LUFS/.exec(r.stderr.toString().split('Summary:').pop() ?? '')?.[1] ?? '?'
}

/** Writes `name=value` to the step's outputs when running in Actions. */
function output(name: string, value: string | number) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`)
}
function summary(markdown: string) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`)
}
const describe = (c: Pick<ClipRequest, 'voice' | 'characterId'>) => `${c.voice.name}${c.characterId ? ` (${c.characterId})` : ''}`
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ')

/** Synthesiser that authenticates lazily, so runs with nothing to synthesise make no API calls at all. */
function googleSynthesizer(fetch: FetchLike) {
  let headers: Promise<Record<string, string>> | undefined
  return async (text: string, voice: Voice, label: string) => {
    headers ??= authHeaders(process.env.GCP_TTS_KEY ?? '', fetch)
    return encodeMp3(await synthesize(text, voice, await headers, fetch), label)
  }
}

export async function main(args: string[], root = process.cwd()): Promise<void> {
  const contentDir = resolve(root, 'content')
  const cast = loadCast(resolve(root, 'docs/characters'), RESERVED_VOICES)
  const speak = googleSynthesizer(fetch as unknown as FetchLike)

  if (args[0] === '--audition') {
    const dir = resolve(root, args[1] ?? 'tts-audition')
    mkdirSync(dir, { recursive: true })
    const failures: string[] = []
    summary('| Character | Voice | Loudness (LUFS) | Line |\n| --- | --- | --- | --- |')
    const voices = [
      ...cast.map((c) => ({ id: c.characterId, name: c.name, voice: c.voice, line: c.auditionLine })),
      { id: 'learner', name: 'Learner (model answers)', voice: LEARNER_VOICE, line: 'Guten Morgen, ich bin die neue Sopranistin und habe um zehn Probe.' },
      ...Object.entries(ROLE_VOICES).map(([role, voice]) => ({ id: `role-${role.toLowerCase()}`, name: role, voice, line: 'Guten Tag! Kann ich Ihnen helfen?' })),
    ]
    for (const c of voices) {
      try {
        const mp3 = await speak(c.line, c.voice, c.id)
        writeFileSync(join(dir, `${c.id}.mp3`), mp3)
        const lufs = loudness(mp3)
        console.log(`${c.id}: ${c.voice.name} OK, ${lufs} LUFS`)
        summary(`| ${c.name} | ${c.voice.name} | ${lufs} | ${cell(c.line)} |`)
      } catch (e) {
        failures.push(`${c.id}: ${(e as Error).message}`)
        summary(`| ${c.name} | ${c.voice.name} | **failed** | ${cell((e as Error).message)} |`)
      }
    }
    if (failures.length) throw new Error(`Voice preflight failed for ${failures.length} of ${voices.length} voices:\n${failures.join('\n')}`)
    return
  }

  const bundle = loadContentFile(join(contentDir, 'bundle.json'))
  const plan = planClips(bundle, cast)
  for (const id of plan.skipped) console.warn(`audio record ${id} has no transcript or text to speak; skipped`)

  if (args[0] === '--plan') {
    const missing = missingClips(contentDir, plan)
    console.log(`${plan.clips.length} clips needed, ${missing.length} to synthesise`)
    for (const c of missing) console.log(`  ${c.target}: ${describe(c)}: ${c.text}`)
    output('synthesize', missing.length)
    return
  }

  const result = await generate(contentDir, plan, (c) => speak(c.text, c.voice, `${c.target} with ${describe(c)}`))
  console.log(`${result.needed} clips needed: ${result.reused} reused, ${result.synthesized.length} synthesised, ${result.removed.length} removed`)
  output('synthesized', result.synthesized.length)
  summary(`**TTS:** ${result.needed} clips needed; ${result.reused} reused, ${result.synthesized.length} synthesised, ${result.removed.length} removed.`)
  if (result.synthesized.length) {
    summary('\n| Target | Voice | Text |\n| --- | --- | --- |')
    for (const c of result.synthesized) summary(`| ${c.target} | ${describe(c)} | ${cell(c.text)} |`)
  }
}
