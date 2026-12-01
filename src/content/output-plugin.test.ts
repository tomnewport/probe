import { afterAll, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, type Rollup } from 'vite'
import { collectContentOutput, contentOutput } from './output-plugin'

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
      packs: [{ id: 't', title: 'Track', bytes: 1234, files: [{ url: 'content/audio/takt.mp3', bytes: 1234 }] }],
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

describe('score excerpt output', () => {
  const scoreDir = mkdtempSync(join(tmpdir(), 'probe-scores-'))
  afterAll(() => rmSync(scoreDir, { recursive: true, force: true }))
  const map = {
    viewBox: [0, 0, 100, 50],
    bars: [{ id: 'm1', n: '1', box: [0, 0, 100, 50], beats: [{ beat: 1, box: [0, 0, 100, 50] }] }],
    rehearsalMarks: [],
    markings: [],
    words: [],
  }
  const score = { id: 's.a', title: 'A', composer: 'Probe', work: 'A', source: 'Original', rights: 'Original work' }
  const write = (name: string, scores: object[], files: Record<string, string>) => {
    const root = join(scoreDir, name)
    mkdirSync(join(root, 'scores', 'a'), { recursive: true })
    for (const [f, text] of Object.entries(files)) writeFileSync(join(root, f), text)
    const file = join(root, 'bundle.json')
    writeFileSync(file, JSON.stringify({ ...bundle, scores }))
    return file
  }

  it('emits each excerpt’s SVG and map at its content URL', () => {
    const file = write('ok', [{ ...score, svg: 'scores/a/excerpt.svg', map: 'scores/a/map.json' }], {
      'scores/a/excerpt.svg': '<svg viewBox="0 0 100 50"></svg>',
      'scores/a/map.json': JSON.stringify(map),
    })
    const { json, svgPaths } = collectContentOutput(file)
    expect(JSON.parse(json.get('content/scores/a/map.json')!)).toEqual(map)
    expect([...svgPaths.keys()]).toEqual(['content/scores/a/excerpt.svg'])
  })

  it('fails on a missing SVG, a map outside the content folder, an invalid map or malformed JSON', () => {
    const missing = write('missing', [{ ...score, svg: 'scores/a/excerpt.svg' }], {})
    expect(() => collectContentOutput(missing)).toThrow(/scores\.0\.svg: file not found/)
    const outside = write('outside', [{ ...score, map: '../map.json' }], { 'scores/a/map.json': JSON.stringify(map) })
    writeFileSync(join(scoreDir, 'map.json'), JSON.stringify(map))
    expect(() => collectContentOutput(outside)).toThrow(/scores\.0\.map: file not found/)
    const invalid = write('invalid', [{ ...score, map: 'scores/a/map.json' }], {
      'scores/a/map.json': JSON.stringify({ ...map, bars: [] }),
    })
    expect(() => collectContentOutput(invalid)).toThrow(/scores\.0\.map: invalid score map/)
    const malformed = write('malformed', [{ ...score, map: 'scores/a/map.json' }], { 'scores/a/map.json': '{"bars": [' })
    expect(() => collectContentOutput(malformed)).toThrow(/scores\.0\.map: invalid JSON in scores\/a\/map\.json/)
  })
})
