import { afterAll, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, type Rollup } from 'vite'
import { contentOutput } from './output-plugin'

const dir = mkdtempSync(join(tmpdir(), 'probe-output-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const bundle = {
  version: 2,
  tracks: [{ id: 't', title: 'Track', lessonIds: ['l'] }],
  lessons: [{ id: 'l', title: 'Lesson', type: 'vocab', itemIds: ['v.a', 'v.b', 'v.c'] }],
  vocab: [
    { id: 'v.a', de: 'Takt', en: ['bar'], partOfSpeech: 'noun', article: 'der', audioId: 'a.takt' },
    { id: 'v.b', de: 'Ton', en: ['note'], partOfSpeech: 'noun', article: 'der', audioId: 'a.gone' },
    { id: 'v.c', de: 'Bühne', en: ['stage'], partOfSpeech: 'noun', article: 'die', audioId: 'a.escape' },
  ],
  grammar: [],
  conversations: [],
  stories: [],
  scores: [],
  audio: [
    { id: 'a.takt', file: 'audio/takt.mp3', source: 'tts' },
    { id: 'a.gone', file: 'audio/gone.mp3', source: 'tts' },
    { id: 'a.escape', file: '../secret.mp3', source: 'tts' },
  ],
}

async function buildOutput() {
  const content = join(dir, 'content')
  mkdirSync(join(content, 'audio'), { recursive: true })
  writeFileSync(join(content, 'bundle.json'), JSON.stringify(bundle))
  writeFileSync(join(content, 'audio', 'takt.mp3'), Buffer.alloc(1234))
  writeFileSync(join(dir, 'secret.mp3'), 'not content')
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>t</title>')
  const warnings: string[] = []
  const result = (await build({
    root: dir,
    configFile: false,
    logLevel: 'silent',
    build: {
      outDir: join(dir, 'dist'),
      write: false,
      rollupOptions: { onwarn: (w) => void warnings.push(w.message) },
    },
    plugins: [contentOutput(join(content, 'bundle.json'))],
  })) as Rollup.RolldownOutput
  const assets = new Map(
    result.output.filter((o) => o.type === 'asset').map((o) => [o.fileName, o.source] as const),
  )
  return { assets, warnings }
}

describe('vite build with the content output plugin', async () => {
  const { assets, warnings } = await buildOutput()

  it('emits the content bundle', () => {
    expect(JSON.parse(String(assets.get('content/bundle.json')))).toEqual(bundle)
  })

  it('emits a pack manifest with download sizes', () => {
    expect(JSON.parse(String(assets.get('content/packs.json')))).toEqual({
      contentVersion: 2,
      packs: [{ id: 't', title: 'Track', bytes: 1234, files: [{ url: 'content/audio/takt.mp3', bytes: 1234, source: 'tts' }] }],
    })
  })

  it('emits audio files that exist inside the content folder only', () => {
    expect((assets.get('content/audio/takt.mp3') as Uint8Array).byteLength).toBe(1234)
    expect([...assets.keys()].filter((k) => k.endsWith('.mp3'))).toEqual(['content/audio/takt.mp3'])
  })

  it('warns about missing audio files', () => {
    expect(warnings.join('\n')).toMatch(/audio\/gone\.mp3/)
  })
})

describe('generated TTS clips in the build', async () => {
  const { planClips } = await import('../tts/plan')
  const { loadCast } = await import('../tts/cast')
  const { fileURLToPath } = await import('node:url')
  const castDir = fileURLToPath(new URL('../../docs/characters', import.meta.url))
  const tts = {
    version: 1,
    tracks: [{ id: 't', title: 'Track', lessonIds: ['l'] }],
    lessons: [{ id: 'l', title: 'Lesson', type: 'conversation', itemIds: ['c.pf', 'c.kbb', 'c.rec'] }],
    vocab: [],
    grammar: [],
    conversations: [
      { id: 'c.pf', speaker: 'Pförtner', prompt: 'Guten Morgen!', modelAnswers: ['Hallo.'] },
      { id: 'c.kbb', speaker: 'KBB', prompt: 'Willkommen.', modelAnswers: ['Danke.'] },
      { id: 'c.rec', speaker: 'Dirigent', prompt: 'Noch einmal.', modelAnswers: ['Gern.'], audioId: 'a.rec' },
    ],
    stories: [],
    scores: [],
    audio: [{ id: 'a.rec', file: 'audio/rec.mp3', source: 'recorded' }],
  } as const

  async function buildTts(bundleJson: object) {
    const root = mkdtempSync(join(tmpdir(), 'probe-tts-output-'))
    const content = join(root, 'content')
    mkdirSync(join(content, 'audio'), { recursive: true })
    mkdirSync(join(content, 'tts'), { recursive: true })
    writeFileSync(join(content, 'bundle.json'), JSON.stringify(bundleJson))
    writeFileSync(join(content, 'audio', 'rec.mp3'), Buffer.alloc(300))
    // Only the Pförtner clip has been generated (and stays on disk if a recording replaces it); KBB's is pending.
    const plan = planClips(tts as never, loadCast(castDir))
    const pf = plan.clips.find((c) => c.target === 'conversation:c.pf')!
    writeFileSync(join(content, pf.file), Buffer.alloc(500))
    writeFileSync(join(root, 'index.html'), '<!doctype html><title>t</title>')
    const result = (await build({
      root,
      configFile: false,
      logLevel: 'silent',
      build: { outDir: join(root, 'dist'), write: false },
      plugins: [contentOutput(join(content, 'bundle.json'), castDir)],
    })) as Rollup.RolldownOutput
    rmSync(root, { recursive: true, force: true })
    const assets = new Map(result.output.filter((o) => o.type === 'asset').map((o) => [o.fileName, o.source] as const))
    return { assets, pf }
  }

  it('puts generated clips into the track pack as tts, next to recordings', async () => {
    const { assets, pf } = await buildTts(tts)
    expect(JSON.parse(String(assets.get('content/packs.json'))).packs[0].files).toEqual([
      { url: `content/${pf.file}`, bytes: 500, source: 'tts' },
      { url: 'content/audio/rec.mp3', bytes: 300, source: 'recorded' },
    ])
    expect(assets.has(`content/${pf.file}`)).toBe(true)
    const bundle = JSON.parse(String(assets.get('content/bundle.json')))
    expect(bundle.conversations.map((c: { audioId?: string }) => c.audioId)).toEqual(['tts.c.pf', undefined, 'a.rec'])
  })

  it('uses a recording that replaces a generated clip', async () => {
    const recorded = {
      ...tts,
      conversations: tts.conversations.map((c) => (c.id === 'c.pf' ? { ...c, audioId: 'a.rec' } : c)),
    }
    const { assets } = await buildTts(recorded)
    expect(JSON.parse(String(assets.get('content/packs.json'))).packs[0].files).toEqual([
      { url: 'content/audio/rec.mp3', bytes: 300, source: 'recorded' },
    ])
  })
})
