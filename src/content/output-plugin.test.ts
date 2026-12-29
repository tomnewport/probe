import { afterAll, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, type Rollup } from 'vite'
import { createHash } from 'node:crypto'
import { collectContentOutput, contentOutput, publicFileVersion } from './output-plugin'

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
  lines: [
    { id: 'line.call', speaker: 'Inspizient', de: 'Bitte zur Bühne!', en: 'To the stage, please!', audioId: 'a.call' },
    { id: 'line.lost', speaker: 'Inspizient', de: 'Ruhe bitte!', en: 'Quiet, please!', audioId: 'a.lost' },
  ],
  audio: [
    { id: 'a.call', file: 'audio/call.mp3', source: 'tts' },
    { id: 'a.lost', file: 'audio/lost.mp3', source: 'tts' },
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
  writeFileSync(join(content, 'audio', 'call.mp3'), Buffer.alloc(56))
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

  it('emits the content bundle, listing only the audio clips that are in the build', () => {
    const { vocab: [takt, ton, buehne], ...rest } = bundle
    const { audioId: _ton, ...tonWithoutAudio } = ton
    const { audioId: _buehne, ...buehneWithoutAudio } = buehne
    const [call, lost] = bundle.lines
    const { audioId: _lost, ...lostWithoutAudio } = lost
    expect(JSON.parse(String(assets.get('content/bundle.json')))).toEqual({
      ...rest,
      vocab: [takt, tonWithoutAudio, buehneWithoutAudio],
      lines: [call, lostWithoutAudio],
      audio: [bundle.audio[0], bundle.audio[2]],
    })
  })

  it('references no audio file that the build does not emit, so none is requested and fails', () => {
    const emitted = JSON.parse(String(assets.get('content/bundle.json')))
    for (const clip of emitted.audio) expect(assets.has(`content/${clip.file}`)).toBe(true)
  })

  it('emits a pack manifest with download sizes', () => {
    expect(JSON.parse(String(assets.get('content/packs.json')))).toEqual({
      contentVersion: 2,
      packs: [{ id: 't', title: 'Track', bytes: 1234, files: [{ url: 'content/audio/takt.mp3', bytes: 1234, source: 'tts' }] }],
    })
  })

  it('emits audio files that exist inside the content folder only', () => {
    expect((assets.get('content/audio/takt.mp3') as Uint8Array).byteLength).toBe(1234)
    expect([...assets.keys()].filter((k) => k.endsWith('.mp3')).sort()).toEqual(['content/audio/call.mp3', 'content/audio/takt.mp3'])
  })

  it('emits the audio of spoken lines, outside any track pack', () => {
    expect((assets.get('content/audio/call.mp3') as Uint8Array).byteLength).toBe(56)
    const { packs } = JSON.parse(String(assets.get('content/packs.json')))
    expect(JSON.stringify(packs)).not.toContain('call.mp3')
  })

  it('warns about missing audio files', () => {
    expect(warnings.join('\n')).toMatch(/audio\/gone\.mp3/)
  })

  it('warns about every clip it leaves out of the bundle, including those in no pack', () => {
    expect(warnings.join('\n')).toContain('audio file not found, left out of the bundle (spoken instead): audio/lost.mp3')
    // Pack files are reported once, by the pack warning.
    expect(warnings.filter((w) => w.includes('audio/gone.mp3'))).toHaveLength(1)
  })
})

describe('generated TTS clips in the build', async () => {
  const { planClips } = await import('../tts/plan')
  const { loadCast } = await import('../tts/cast')
  const { fileURLToPath } = await import('node:url')
  const castDir = fileURLToPath(new URL('../../docs/characters', import.meta.url))
  const tts = {
    version: 1,
    tracks: [{ id: 't', title: 'Track', lessonIds: ['l', 'l.v'] }],
    lessons: [
      { id: 'l', title: 'Lesson', type: 'conversation', itemIds: ['c.pf', 'c.kbb', 'c.rec'] },
      { id: 'l.v', title: 'Vocab', type: 'vocab', itemIds: ['v.pf'] },
    ],
    vocab: [{ id: 'v.pf', de: 'Pförtner', en: ['porter'], partOfSpeech: 'noun', article: 'der' }],
    grammar: [],
    conversations: [
      { id: 'c.pf', speaker: 'Pförtner', prompt: 'Guten Morgen!', modelAnswers: ['Hallo.', 'Guten Morgen.'] },
      { id: 'c.kbb', speaker: 'KBB', prompt: 'Willkommen.', modelAnswers: ['Danke.', 'Vielen Dank.'] },
      { id: 'c.rec', speaker: 'Dirigent', prompt: 'Noch einmal.', modelAnswers: ['Gern.', 'Natürlich.'], audioId: 'a.rec' },
    ],
    stories: [],
    scores: [],
    lines: [{ id: 'line.weg', speaker: 'Pförtner', de: 'Gehen Sie geradeaus.', en: 'Go straight on.', audioId: 'a.weg' }],
    audio: [
      { id: 'a.rec', file: 'audio/rec.mp3', source: 'recorded' },
      { id: 'a.weg', file: 'audio/weg.mp3', source: 'tts' },
    ],
  } as const

  async function buildTts(bundleJson: object) {
    const root = mkdtempSync(join(tmpdir(), 'probe-tts-output-'))
    const content = join(root, 'content')
    mkdirSync(join(content, 'audio'), { recursive: true })
    mkdirSync(join(content, 'tts'), { recursive: true })
    writeFileSync(join(content, 'bundle.json'), JSON.stringify(bundleJson))
    writeFileSync(join(content, 'audio', 'rec.mp3'), Buffer.alloc(300))
    // Only the Pförtner and vocab clips have been generated (the Pförtner's stays on disk if a recording replaces it); KBB's is pending.
    const plan = planClips(tts as never, loadCast(castDir))
    const pf = plan.clips.find((c) => c.target === 'conversation:c.pf')!
    const vocab = plan.clips.find((c) => c.target === 'vocab:v.pf')!
    writeFileSync(join(content, pf.file), Buffer.alloc(500))
    writeFileSync(join(content, vocab.file), Buffer.alloc(200))
    const line = plan.clips.find((c) => c.target === 'audio:a.weg')!
    writeFileSync(join(content, line.file), Buffer.alloc(80))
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
    return { assets, pf, vocab, line }
  }

  it('generates a spoken line in its speaker’s voice and emits it outside the packs', async () => {
    const { assets, line } = await buildTts(tts)
    expect(line).toMatchObject({ text: 'Gehen Sie geradeaus.', characterId: 'karl' })
    expect((assets.get(`content/${line.file}`) as Uint8Array).byteLength).toBe(80)
    expect(String(assets.get('content/packs.json'))).not.toContain(line.file)
    const bundle = JSON.parse(String(assets.get('content/bundle.json')))
    expect(bundle.audio).toContainEqual({ id: 'a.weg', file: line.file, source: 'tts' })
  })

  it('puts generated clips into the track pack as tts, next to recordings', async () => {
    const { assets, pf, vocab } = await buildTts(tts)
    expect(JSON.parse(String(assets.get('content/packs.json'))).packs[0].files).toEqual(
      expect.arrayContaining([
        { url: `content/${pf.file}`, bytes: 500, source: 'tts' },
        { url: 'content/audio/rec.mp3', bytes: 300, source: 'recorded' },
        { url: `content/${vocab.file}`, bytes: 200, source: 'tts' },
      ]),
    )
    expect(JSON.parse(String(assets.get('content/packs.json'))).packs[0].files).toHaveLength(3)
    expect(assets.has(`content/${pf.file}`)).toBe(true)
    const bundle = JSON.parse(String(assets.get('content/bundle.json')))
    expect(bundle.conversations.map((c: { audioId?: string }) => c.audioId)).toEqual(['tts.c.pf', undefined, 'a.rec'])
    expect(bundle.vocab[0].audioId).toBe('tts.v.pf')
    expect(bundle.audio).toContainEqual({ id: 'tts.v.pf', file: vocab.file, source: 'tts', transcript: 'der Pförtner' })
  })

  it('uses a recording that replaces a generated clip', async () => {
    const recorded = {
      ...tts,
      conversations: tts.conversations.map((c) => (c.id === 'c.pf' ? { ...c, audioId: 'a.rec' } : c)),
    }
    const { assets, pf, vocab } = await buildTts(recorded)
    const files = JSON.parse(String(assets.get('content/packs.json'))).packs[0].files
    expect(files).toEqual(
      expect.arrayContaining([
        { url: 'content/audio/rec.mp3', bytes: 300, source: 'recorded' },
        { url: `content/${vocab.file}`, bytes: 200, source: 'tts' },
      ]),
    )
    expect(files).toHaveLength(2)
    expect(files.some((f: { url: string }) => f.url === `content/${pf.file}`)).toBe(false)
  })
})

describe('score excerpt output', () => {
  const scoreDir = mkdtempSync(join(tmpdir(), 'probe-scores-'))
  afterAll(() => rmSync(scoreDir, { recursive: true, force: true }))
  const map = {
    viewBox: [0, 0, 100, 50],
    bars: [{ id: 'm1', n: '1', box: [0, 0, 100, 50], staff: [0, 10, 100, 20], beats: [{ beat: 1, box: [0, 0, 100, 50] }] }],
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

  it('fails when a marking card names a marking that is not in the map', () => {
    const marked = { ...map, markings: [{ id: 'dir-a', type: 'dir', text: 'ruhig', bar: '1', box: [10, 10, 20, 10] }] }
    const files = { 'scores/a/map.json': JSON.stringify(marked) }
    const link = (markingId: string) => [{ ...score, map: 'scores/a/map.json', markings: [{ markingId, vocabId: 'v.a', usageId: 'v.b' }] }]
    expect(() => collectContentOutput(write('marked', link('dir-a'), files))).not.toThrow()
    expect(() => collectContentOutput(write('unmarked', link('dir-b'), files))).toThrow(
      /scores\.0\.markings\.0\.markingId: no marking "dir-b" in scores\/a\/map\.json/,
    )
  })
})

describe('the cast in the build output', () => {
  it('emits the validated cast as content/cast.json, without the generator-only audition lines', () => {
    const { json } = collectContentOutput(fileURLToPath(new URL('../../content/bundle.json', import.meta.url)))
    const cast = JSON.parse(json.get('content/cast.json')!)
    expect(cast).toHaveLength(10)
    expect(cast.find((c: { characterId: string }) => c.characterId === 'karl')).toEqual({
      characterId: 'karl',
      name: 'Karl',
      role: 'Pförtner',
      speakerAliases: ['Karl', 'Pförtner', 'Pfoertner', 'Porter', 'Stage door keeper'],
      voice: { languageCode: 'de-DE', name: 'de-DE-Chirp3-HD-Algieba' },
      poses: ['neutral', 'action', 'reward'],
      images: {
        avatar: { src: 'characters/karl-avatar.webp', alt: 'Karl' },
        poses: {
          neutral: { src: 'characters/karl-neutral.webp', alt: 'Karl, neutral pose' },
          action: { src: 'characters/karl-action.webp', alt: 'Karl, action pose' },
          reward: { src: 'characters/karl-reward.webp', alt: 'Karl, reward pose' },
        },
      },
    })
  })

  it('versions each image URL with a hash of its content, which changes when the image is regenerated', () => {
    const file = fileURLToPath(new URL('../../content/bundle.json', import.meta.url))
    const publicDir = fileURLToPath(new URL('../../public', import.meta.url))
    const { json } = collectContentOutput(file, undefined, publicDir)
    const karl = JSON.parse(json.get('content/cast.json')!).find((c: { characterId: string }) => c.characterId === 'karl')
    const hash = (f: string) => createHash('sha256').update(readFileSync(join(publicDir, f))).digest('hex').slice(0, 8)
    expect(karl.images.avatar).toEqual({ src: `characters/karl-avatar.webp?v=${hash('characters/karl-avatar.webp')}`, alt: 'Karl' })
    expect(karl.images.poses.reward.src).toBe(`characters/karl-reward.webp?v=${hash('characters/karl-reward.webp')}`)
    expect(karl.images.poses.reward.src).toMatch(/^characters\/karl-reward\.webp\?v=[0-9a-f]{8}$/)

    const pub = join(dir, 'public')
    mkdirSync(join(pub, 'characters'), { recursive: true })
    writeFileSync(join(pub, 'characters', 'x.webp'), 'old')
    const before = publicFileVersion(pub, 'characters/x.webp')
    writeFileSync(join(pub, 'characters', 'x.webp'), 'new')
    expect(publicFileVersion(pub, 'characters/x.webp')).not.toBe(before)
    expect(publicFileVersion(pub, 'characters/missing.webp')).toBeUndefined()
    expect(publicFileVersion(pub, '../outside.webp')).toBeUndefined()
  })
})
