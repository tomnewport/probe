import { afterAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite'
import { contentValidation } from './vite-plugin'

const dir = mkdtempSync(join(tmpdir(), 'probe-content-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

function buildWith(content: string) {
  const file = join(dir, 'bundle.json')
  writeFileSync(file, content)
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>t</title>')
  return build({
    root: dir,
    configFile: false,
    logLevel: 'silent',
    build: { outDir: join(dir, 'dist'), write: false },
    plugins: [contentValidation(file)],
  })
}

const empty = { tracks: [], lessons: [], vocab: [], grammar: [], conversations: [], stories: [], scores: [], audio: [] }

describe('vite build with the content validation plugin', () => {
  it('succeeds on valid content', async () => {
    await expect(buildWith(JSON.stringify({ version: 1, ...empty }))).resolves.toBeDefined()
  })

  it('fails on invalid content', async () => {
    const invalid = { version: 1, ...empty, vocab: [{ id: 'vocab.x', de: 'Takt', en: ['bar'], partOfSpeech: 'noun' }] }
    await expect(buildWith(JSON.stringify(invalid))).rejects.toThrow(/Invalid content[\s\S]*nouns must have an article/)
  })

  it('fails on malformed JSON', async () => {
    await expect(buildWith('{ "version": 1,')).rejects.toThrow(/Invalid content/)
  })
})
