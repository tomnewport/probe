import { afterAll, describe, expect, it } from 'vitest'
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { contentValidation } from './vite-plugin'
import { loadContentWithCast } from './validate'

const dir = mkdtempSync(join(tmpdir(), 'probe-content-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const sheets = fileURLToPath(new URL('../../docs/characters', import.meta.url))

function buildWith(content: string, castDir?: string, onWarn?: (message: string) => void) {
  const file = join(dir, 'bundle.json')
  writeFileSync(file, content)
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>t</title>')
  return build({
    root: dir,
    configFile: false,
    logLevel: 'silent',
    build: {
      outDir: join(dir, 'dist'),
      write: false,
      rolldownOptions: onWarn ? { onwarn: (w) => onWarn(w.message) } : undefined,
    },
    plugins: [contentValidation(file, castDir)],
  })
}

/** A copy of the cast sheets in a temp folder, with `edit` applied to one sheet. */
function castWith(sheet: string, edit: (markdown: string) => string) {
  const castDir = mkdtempSync(join(dir, 'cast-'))
  for (const f of readdirSync(sheets)) copyFileSync(join(sheets, f), join(castDir, f))
  writeFileSync(join(castDir, sheet), edit(readFileSync(join(sheets, sheet), 'utf8')))
  return castDir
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

describe('cast mapping in the build', () => {
  const conversation = (speaker: string, characterId?: string) => ({
    version: 1,
    ...empty,
    conversations: [{ id: 'c.a', speaker, prompt: 'Guten Morgen!', modelAnswers: ['Hallo.', 'Guten Morgen.'], ...(characterId ? { characterId } : {}) }],
  })

  it('maps the existing speakers to the cast and warns about the speakers who keep the fallback voice', () => {
    const { cast, warnings } = loadContentWithCast(fileURLToPath(new URL('../../content/bundle.json', import.meta.url)))
    expect(cast).toHaveLength(10)
    // Speakers with no character sheet: the KBB (Ankommen) and the costume and make-up staff (Technik)
    // and the counter staff (Kantine).
    expect(warnings).toEqual(
      ['KBB', 'Gewandmeisterin', 'Maskenbildner', 'Kantine'].map((speaker) =>
        expect.stringMatching(new RegExp(`^speaker "${speaker}" matches no cast alias and keeps the fallback voice`)),
      ),
    )
  })

  it('warns about an unmapped speaker without failing', async () => {
    const warnings: string[] = []
    await expect(buildWith(JSON.stringify(conversation('KBB')), sheets, (m) => warnings.push(m))).resolves.toBeDefined()
    expect(warnings.join('\n')).toMatch(/speaker "KBB" matches no cast alias and keeps the fallback voice \(conversations\.0\)/)
  })

  it('fails on an unknown characterId', async () => {
    await expect(buildWith(JSON.stringify(conversation('Pförtner', 'karel')), sheets)).rejects.toThrow(
      /conversations\.0\.characterId: "karel" is not in the cast/,
    )
  })

  it('fails on a scene with an unknown character', async () => {
    const scene = {
      characters: [{ characterId: 'karel', pose: 'neutral' }],
      lines: [{ characterId: 'karel', de: 'Hallo!', en: 'Hello!' }],
    }
    const content = { ...conversation('Pförtner'), lessons: [{ id: 'l.a', title: 'A', type: 'conversation', itemIds: ['c.a'], scene }] }
    await expect(buildWith(JSON.stringify(content), sheets)).rejects.toThrow(/lessons\.0\.scene\.characters\.0\.characterId: "karel" is not in the cast/)
  })

  it('fails on a malformed voice assignment block', async () => {
    const castDir = castWith('karl.md', (md) => md.replace('"characterId": "karl",', '"characterId": "karl"'))
    await expect(buildWith(JSON.stringify(conversation('Pförtner')), castDir)).rejects.toThrow(/Invalid cast sheet karl\.md: voice assignment is not valid JSON/)
  })

  it('fails on a second sheet claiming an existing characterId', async () => {
    // Each sheet's characterId must match its file name, so a copy claiming "karl" is rejected.
    const castDir = castWith('karl.md', (md) => md)
    copyFileSync(join(castDir, 'karl.md'), join(castDir, 'karl-copy.md'))
    await expect(buildWith(JSON.stringify(conversation('Pförtner')), castDir)).rejects.toThrow(/karl-copy\.md.*does not match the file name/)
  })

  it('fails on an alias claimed by two characters, ignoring case', async () => {
    const castDir = castWith('ines.md', (md) => md.replace('"speakerAliases": [', '"speakerAliases": [\n    "pförtner",'))
    await expect(buildWith(JSON.stringify(conversation('Pförtner')), castDir)).rejects.toThrow(/speaker alias "pförtner" matches both ines and karl/)
  })
})
