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
