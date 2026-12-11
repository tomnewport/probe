import { afterEach, describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ContentBundle } from '../content/schema'
import type { CastMember } from './cast'
import { encodeMp3 } from './cli'
import { generate, isValidClip, missingClips } from './generate'
import { planClips, type ClipRequest } from './plan'

const cast: CastMember[] = [
  {
    characterId: 'karl',
    name: 'Karl',
    role: 'Pförtner',
    speakerAliases: ['Pförtner'],
    voice: { languageCode: 'de-DE', name: 'de-DE-Chirp3-HD-Algieba' },
    poses: ['neutral'],
    auditionLine: 'Guten Morgen!',
  },
]

// Model answers are left empty so each conversation node needs exactly one clip (its prompt).
const base: ContentBundle = {
  version: 1,
  tracks: [],
  lessons: [],
  vocab: [],
  grammar: [],
  conversations: [{ id: 'c.a', speaker: 'Pförtner', prompt: 'Guten Morgen!', modelAnswers: [] }],
  stories: [],
  scores: [],
  lines: [],
  audio: [{ id: 'a.pf', file: 'audio/pf.mp3', source: 'tts', transcript: 'der Pförtner' }],
}

const MP3 = Uint8Array.from([0xff, 0xfb, 0x90, 0x00])
let dirs: string[] = []
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
  dirs = []
})
const contentDir = () => {
  const d = mkdtempSync(join(tmpdir(), 'probe-tts-'))
  dirs.push(d)
  return d
}
const fakeSynth = () => vi.fn(async (_: ClipRequest) => MP3)

describe('generate', () => {
  it('synthesises every clip the first time and writes the manifest', async () => {
    const dir = contentDir()
    const synth = fakeSynth()
    const plan = planClips(base, cast)
    const result = await generate(dir, plan, synth)
    expect(synth).toHaveBeenCalledTimes(2)
    expect(result).toMatchObject({ needed: 2, reused: 0, removed: [] })
    for (const c of plan.clips) expect(isValidClip(join(dir, c.file))).toBe(true)
    const manifest = JSON.parse(readFileSync(join(dir, 'tts/manifest.json'), 'utf8'))
    expect(manifest.clips.map((c: { target: string }) => c.target)).toEqual(['audio:a.pf', 'conversation:c.a'])
  })

  it('on a second content change reuses pending clips and adds only new or changed audio', async () => {
    const dir = contentDir()
    await generate(dir, planClips(base, cast), fakeSynth())
    const changed: ContentBundle = {
      ...base,
      conversations: [
        base.conversations[0],
        { id: 'c.b', speaker: 'KBB', prompt: 'Willkommen im KBB.', modelAnswers: [] },
      ],
      audio: [{ ...base.audio[0], transcript: 'der Pförtner, die Pförtner' }],
    }
    const synth = fakeSynth()
    const result = await generate(dir, planClips(changed, cast), synth)
    expect(synth.mock.calls.map(([c]) => c.target)).toEqual(['audio:a.pf', 'conversation:c.b'])
    expect(result.reused).toBe(1)
    expect(result.removed).toHaveLength(1)
    expect(readdirSync(join(dir, 'tts')).filter((f) => f.endsWith('.mp3'))).toHaveLength(3)
  })

  it('makes no synthesis calls and no changes for unchanged input or a display-only rename', async () => {
    const dir = contentDir()
    await generate(dir, planClips(base, cast), fakeSynth())
    const before = readFileSync(join(dir, 'tts/manifest.json'), 'utf8')
    const renamed = { ...base, conversations: [{ ...base.conversations[0], speaker: 'Karl', characterId: 'karl' }] }
    const synth = fakeSynth()
    for (const b of [base, renamed]) {
      expect(missingClips(dir, planClips(b, cast))).toEqual([])
      expect(await generate(dir, planClips(b, cast), synth)).toMatchObject({ needed: 2, reused: 2, synthesized: [], removed: [] })
      expect(readFileSync(join(dir, 'tts/manifest.json'), 'utf8')).toBe(before)
    }
    expect(synth).not.toHaveBeenCalled()
  })

  it('regenerates a clip whose voice changes', async () => {
    const dir = contentDir()
    await generate(dir, planClips(base, cast), fakeSynth())
    const recast = [{ ...cast[0], voice: { languageCode: 'de-DE', name: 'de-DE-Chirp3-HD-Puck' } }]
    const synth = fakeSynth()
    await generate(dir, planClips(base, recast), synth)
    expect(synth.mock.calls.map(([c]) => `${c.target} ${c.voice.name}`)).toEqual(['conversation:c.a de-DE-Chirp3-HD-Puck'])
  })

  it('synthesises a clip shared by two targets once', async () => {
    const same = { ...base, audio: [{ ...base.audio[0], transcript: 'Guten Morgen!', characterId: 'karl' }] }
    const synth = fakeSynth()
    expect(await generate(contentDir(), planClips(same, cast), synth)).toMatchObject({ needed: 1 })
    expect(synth).toHaveBeenCalledTimes(1)
  })

  it('does not reuse an empty or non-MP3 file', async () => {
    const dir = contentDir()
    const plan = planClips(base, cast)
    await generate(dir, plan, fakeSynth())
    writeFileSync(join(dir, plan.clips[0].file), '')
    writeFileSync(join(dir, plan.clips[1].file), '<html>')
    const synth = fakeSynth()
    await generate(dir, plan, synth)
    expect(synth).toHaveBeenCalledTimes(2)
  })

  it('leaves clips in place when synthesis fails, naming the voice', async () => {
    const dir = contentDir()
    await generate(dir, planClips(base, cast), fakeSynth())
    const changed = { ...base, conversations: [{ ...base.conversations[0], prompt: 'Hallo!' }] }
    const failing = vi.fn(async (c: ClipRequest): Promise<Uint8Array> => {
      throw new Error(`Voice ${c.voice.name} (de-DE) failed: HTTP 403`)
    })
    await expect(generate(dir, planClips(changed, cast), failing)).rejects.toThrow(/de-DE-Chirp3-HD-Algieba/)
    for (const c of planClips(base, cast).clips) expect(existsSync(join(dir, c.file))).toBe(true)
  })
})

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0

describe.skipIf(!hasFfmpeg)('encodeMp3', () => {
  it('encodes LINEAR16 WAV as loudness-normalised mono 24 kHz / 48 kbps MP3', () => {
    const wav = spawnSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1:sample_rate=24000', '-ac', '1', '-c:a', 'pcm_s16le', '-f', 'wav', 'pipe:1']).stdout
    const mp3 = encodeMp3(wav, 'test')
    expect(mp3.byteLength).toBeGreaterThan(1000)
    const dir = contentDir()
    const file = join(dir, 'a.mp3')
    writeFileSync(file, mp3)
    expect(isValidClip(file)).toBe(true)
  })
})
