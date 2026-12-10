import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { validateContent, loadContentFile } from './validate'
import type { ContentBundle } from './schema'

const bundleFile = fileURLToPath(new URL('../../content/bundle.json', import.meta.url))

/** A small bundle with one valid record of every kind. */
function validBundle(): ContentBundle {
  return {
    version: 3,
    tracks: [{ id: 'track.probe', title: 'Probe', lessonIds: ['lesson.v', 'lesson.g', 'lesson.c', 'lesson.s', 'lesson.x'] }],
    lessons: [
      { id: 'lesson.v', title: 'Words', type: 'vocab', itemIds: ['vocab.takt'] },
      { id: 'lesson.g', title: 'Sie-imperative', type: 'grammar', itemIds: ['grammar.sie-imperativ'] },
      { id: 'lesson.c', title: 'KBB', type: 'conversation', itemIds: ['conv.a'] },
      { id: 'lesson.s', title: 'Story', type: 'story', itemIds: ['story.erste-probe'] },
      { id: 'lesson.x', title: 'Score', type: 'score', itemIds: ['score.excerpt-1'] },
    ],
    vocab: [
      { id: 'vocab.takt', de: 'Takt', en: ['bar'], partOfSpeech: 'noun', article: 'der', audioId: 'audio.takt' },
      { id: 'vocab.atmen', de: 'atmen', en: ['to breathe'], partOfSpeech: 'verb' },
    ],
    grammar: [
      {
        id: 'grammar.sie-imperativ',
        title: 'Sie-imperative',
        examples: [
          { de: 'Kommen Sie bitte!', en: 'Please come!' },
          { de: 'Singen Sie bitte!', en: 'Please sing!' },
        ],
        variations: [
          { id: 'warten', prompt: 'Ask someone to wait.', answers: ['Warten Sie bitte!', 'Bitte warten Sie!'] },
          { id: 'atmen', prompt: 'Ask someone to breathe.', answers: ['Atmen Sie bitte!'] },
          { id: 'hoeren', prompt: 'Ask someone to listen.', answers: ['Hören Sie bitte!'] },
          { id: 'setzen', prompt: 'Ask someone to sit down.', answers: ['Setzen Sie sich bitte!'] },
          { id: 'beginnen', prompt: 'Ask someone to begin.', answers: ['Beginnen Sie bitte!'] },
          { id: 'wiederholen', prompt: 'Ask someone to repeat it.', answers: ['Wiederholen Sie bitte!'] },
        ],
      },
    ],
    conversations: [
      { id: 'conv.a', speaker: 'KBB', prompt: 'Haben Sie morgen Zeit?', modelAnswers: ['Ja, gern.', 'Ja, das passt.'], replies: [{ label: 'Nein', next: 'conv.b' }] },
      { id: 'conv.b', speaker: 'KBB', prompt: 'Und übermorgen?', modelAnswers: ['Ja, das geht.', 'Ja, kein Problem.'] },
    ],
    stories: [
      {
        id: 'story.erste-probe',
        title: 'Die erste Probe',
        paragraphs: ['Anna kommt um zehn ins Theater.'],
        questions: [{ prompt: 'Wann kommt Anna?', kind: 'short', answers: ['um zehn'] }],
      },
    ],
    scores: [
      { id: 'score.excerpt-1', title: 'Excerpt 1', composer: 'Wagner', work: 'Lohengrin', source: 'IMSLP', rights: 'Public domain' },
    ],
    lines: [
      {
        id: 'line.call',
        speaker: 'Inspizient',
        de: 'Frau Neumann, bitte zur Bühne!',
        en: 'Ms Neumann to the stage, please!',
        audioId: 'audio.call',
      },
    ],
    audio: [
      { id: 'audio.takt', file: 'audio/takt.mp3', source: 'recorded' },
      { id: 'audio.call', file: 'audio/call.mp3', source: 'tts' },
    ],
  }
}

function errorsFor(mutate: (b: ContentBundle) => void): string[] {
  const bundle = validBundle()
  mutate(bundle)
  const result = validateContent(bundle)
  return result.ok ? [] : result.errors
}

describe('content schema', () => {
  it('accepts a valid bundle with every record kind', () => {
    expect(validateContent(validBundle())).toEqual({ ok: true, bundle: validBundle() })
  })

  it('accepts the checked-in content bundle', () => {
    expect(() => loadContentFile(bundleFile)).not.toThrow()
  })

  it('requires a positive integer content version', () => {
    expect(errorsFor((b) => delete (b as Partial<ContentBundle>).version)).toEqual([expect.stringMatching(/^version:/)])
    expect(errorsFor((b) => (b.version = 0))).toEqual([expect.stringMatching(/^version:/)])
    expect(errorsFor((b) => (b.version = 1.5))).toEqual([expect.stringMatching(/^version:/)])
  })

  it('requires every record to have a well-formed id', () => {
    expect(errorsFor((b) => delete (b.vocab[0] as Partial<ContentBundle['vocab'][0]>).id)).toEqual([
      expect.stringMatching(/^vocab\.0\.id:/),
    ])
    expect(errorsFor((b) => (b.stories[0].id = 'Story One'))).toEqual([expect.stringMatching(/^stories\.0\.id:/)])
  })

  it('rejects duplicate ids, even across record kinds', () => {
    expect(errorsFor((b) => (b.vocab[1].id = 'vocab.takt'))).toEqual([expect.stringContaining('duplicate id "vocab.takt"')])
    expect(errorsFor((b) => (b.audio[0].id = 'conv.b'))).toContainEqual(expect.stringContaining('duplicate id "conv.b"'))
  })

  it('rejects unknown fields so typos are caught', () => {
    expect(errorsFor((b) => Object.assign(b.lessons[0], { itemIDs: [] }))).toEqual([expect.stringMatching(/^lessons\.0:/)])
  })

  it('requires an article on nouns', () => {
    expect(errorsFor((b) => delete b.vocab[0].article)).toEqual(['vocab.0.article: nouns must have an article'])
  })

  it('lets a compound list its parts, which must join to exactly the word (#138)', () => {
    const takt = { de: 'Takt', en: 'bar' }
    expect(errorsFor((b) => Object.assign(b.vocab[0], { de: 'Taktzahl', parts: [takt, { de: 'zahl', en: 'number' }] }))).toEqual([])
    expect(errorsFor((b) => Object.assign(b.vocab[0], { de: 'Taktzahl', parts: [takt, { de: 'Zahl', en: 'number' }] }))).toEqual([
      'vocab.0.parts: parts must join to exactly the word (`de`)',
    ])
    expect(errorsFor((b) => Object.assign(b.vocab[0], { parts: [takt] }))).toEqual([expect.stringMatching(/^vocab\.0\.parts:/)])
    expect(errorsFor((b) => Object.assign(b.vocab[0], { de: 'Taktzahl', parts: [takt, { de: 'zahl' }] }))).toEqual([
      expect.stringMatching(/^vocab\.0\.parts\.1\.en:/),
    ])
  })

  it('splits the checked-in compounds into parts that each have an English meaning (#138)', () => {
    const bundle = loadContentFile(bundleFile)
    const compounds = bundle.vocab.filter((v) => v.parts)
    expect(compounds.map((v) => v.id)).toEqual(expect.arrayContaining(['vocab.probebuehne', 'vocab.klavierhauptprobe']))
    expect(bundle.vocab.find((v) => v.id === 'vocab.klavierhauptprobe')?.parts).toEqual([
      { de: 'Klavier', en: 'piano' },
      { de: 'haupt', en: 'main' },
      { de: 'probe', en: 'rehearsal' },
    ])
  })

  it('requires at least two model answers on a conversation prompt', () => {
    expect(errorsFor((b) => (b.conversations[0].modelAnswers = ['Ja, gern.']))).toEqual([
      expect.stringMatching(/^conversations\.0\.modelAnswers:/),
    ])
  })

  it('requires model answers, examples and questions to be non-empty', () => {
    expect(errorsFor((b) => (b.conversations[0].modelAnswers = []))).toHaveLength(1)
    expect(errorsFor((b) => (b.grammar[0].examples = []))).toHaveLength(1)
    expect(errorsFor((b) => (b.stories[0].questions = []))).toHaveLength(1)
    expect(errorsFor((b) => (b.scores[0].rights = ' '))).toHaveLength(1)
  })

  it('requires at least 2 model answers on an open story question (#32)', () => {
    const open = { prompt: 'Warum?', kind: 'open' as const, answers: ['Weil.'] }
    expect(errorsFor((b) => b.stories[0].questions.push(open))).toEqual([expect.stringMatching(/^stories\.0\.questions\.1\.answers:/)])
    expect(errorsFor((b) => b.stories[0].questions.push({ ...open, answers: ['Weil.', 'Darum.'] }))).toEqual([])
  })

  it('accepts a story glossary keyed by lower-case words only (#32)', () => {
    expect(errorsFor((b) => (b.stories[0].glossary = { kommt: 'comes', 'bühnen-probe': 'stage rehearsal' }))).toEqual([])
    expect(errorsFor((b) => (b.stories[0].glossary = { Anna: 'Anna' }))).toHaveLength(1)
    expect(errorsFor((b) => (b.stories[0].glossary = { 'um zehn': 'at ten' }))).toHaveLength(1)
    expect(errorsFor((b) => (b.stories[0].glossary = { kommt: ' ' }))).toHaveLength(1)
  })

  it('requires 2–4 examples and 6–10 variations on a grammar pattern', () => {
    expect(errorsFor((b) => b.grammar[0].examples.splice(1))).toEqual([expect.stringMatching(/^grammar\.0\.examples:/)])
    expect(
      errorsFor((b) => b.grammar[0].examples.push(...Array(3).fill({ de: 'Gehen Sie!', en: 'Go!' }))),
    ).toEqual([expect.stringMatching(/^grammar\.0\.examples:/)])
    expect(errorsFor((b) => b.grammar[0].variations.splice(5))).toEqual([expect.stringMatching(/^grammar\.0\.variations:/)])
    expect(
      errorsFor((b) =>
        b.grammar[0].variations.push(...[1, 2, 3, 4, 5].map((n) => ({ id: `gehen-${n}`, prompt: 'Go.', answers: ['Gehen Sie!'] }))),
      ),
    ).toEqual([expect.stringMatching(/^grammar\.0\.variations:/)])
    expect(errorsFor((b) => b.grammar[0].examples.push({ de: 'Gehen Sie!', en: 'Go!' }))).toEqual([])
  })

  it('requires a well-formed id on every grammar variation, unique within its pattern', () => {
    expect(errorsFor((b) => delete (b.grammar[0].variations[2] as { id?: string }).id)).toEqual([
      expect.stringMatching(/^grammar\.0\.variations\.2\.id:/),
    ])
    expect(errorsFor((b) => (b.grammar[0].variations[2].id = 'Hören'))).toEqual([
      expect.stringMatching(/^grammar\.0\.variations\.2\.id:/),
    ])
    expect(errorsFor((b) => (b.grammar[0].variations[3].id = 'warten'))).toEqual([
      'grammar.0.variations.3.id: duplicate variation id "warten" in grammar.sie-imperativ',
    ])
    // Scoped to the pattern: a variation id may match another record's id.
    expect(errorsFor((b) => (b.grammar[0].variations[0].id = 'vocab.atmen'))).toEqual([])
  })

  it('notes a native-speaker check on a lesson as pending, or checked by someone on a date', () => {
    const check = (nativeCheck: unknown) => errorsFor((b) => Object.assign(b.lessons[1], { nativeCheck }))
    expect(check({ status: 'pending' })).toEqual([])
    expect(check({ status: 'pending', notes: 'Waiting for a reviewer.' })).toEqual([])
    expect(check({ status: 'checked', by: 'AB', date: '2026-12-01' })).toEqual([])
    expect(check({ status: 'checked', by: 'AB' })).toEqual(['lessons.1.nativeCheck: a checked lesson needs "by" and "date"'])
    expect(check({ status: 'checked', by: 'AB', date: '1 Dec 2026' })).toEqual([
      expect.stringMatching(/^lessons\.1\.nativeCheck\.date:/),
    ])
    expect(check({ status: 'done' })).toEqual([expect.stringMatching(/^lessons\.1\.nativeCheck\.status:/)])
  })

  it('places character videos on a lesson by post id, before or after its exercises, each post once (#136)', () => {
    const videos = (v: unknown) => errorsFor((b) => Object.assign(b.lessons[1], { videos: v }))
    expect(videos([{ postId: 'feed-pilot-01', placement: 'before' }, { postId: 'feed-post-04', placement: 'after' }])).toEqual([])
    expect(videos([{ postId: 'feed-pilot-01', placement: 'during' }])).toEqual([expect.stringMatching(/^lessons\.1\.videos\.0\.placement:/)])
    expect(videos([{ postId: 'feed-pilot-01', placement: 'after' }, { postId: 'feed-pilot-01', placement: 'before' }])).toEqual([
      'lessons.1.videos: a post is in the lesson twice',
    ])
    expect(videos([{ postId: 'Feed Post', placement: 'after' }])).toEqual([expect.stringMatching(/^lessons\.1\.videos\.0\.postId:/)])
    expect(videos([])).toEqual([expect.stringMatching(/^lessons\.1\.videos:/)])
  })

  it('reads a bundle written before spoken lines existed as having none', () => {
    const { lines, ...older } = validBundle()
    expect(lines).toHaveLength(1)
    const result = validateContent({ ...older, audio: older.audio.slice(0, 1) })
    expect(result.ok && result.bundle.lines).toEqual([])
  })

  it('needs a speaker and both languages on a spoken line', () => {
    expect(errorsFor((b) => Object.assign(b.lines[0], { speaker: ' ', en: undefined }))).toEqual([
      expect.stringMatching(/^lines\.0\.speaker:/),
      expect.stringMatching(/^lines\.0\.en:/),
    ])
  })

  it('lets a spoken line be a reward line, which needs a character (#109)', () => {
    expect(errorsFor((b) => Object.assign(b.lines[0], { reward: true, characterId: 'karl' }))).toEqual([])
    expect(errorsFor((b) => Object.assign(b.lines[0], { reward: true }))).toEqual(['lines.0.characterId: a reward line needs a characterId'])
  })

  it('lets a track list its cast (#109)', () => {
    expect(errorsFor((b) => (b.tracks[0].cast = ['karl', 'mira']))).toEqual([])
    expect(errorsFor((b) => (b.tracks[0].cast = ['Karl']))).toEqual([expect.stringMatching(/^tracks\.0\.cast\.0:/)])
  })

  it('distinguishes synthesised music from speech and recordings', () => {
    expect(errorsFor((b) => Object.assign(b.audio[0], { source: 'synthesized' }))).toEqual([])
    expect(errorsFor((b) => Object.assign(b.audio[0], { source: 'synth' }))).toEqual([
      expect.stringMatching(/^audio\.0\.source:/),
    ])
  })

  it('rejects references that do not resolve', () => {
    expect(errorsFor((b) => (b.tracks[0].lessonIds[0] = 'lesson.missing'))).toEqual([
      'tracks.0.lessonIds.0: "lesson.missing" does not match any lessons record',
    ])
    expect(errorsFor((b) => (b.vocab[0].audioId = 'audio.missing'))).toEqual([
      'vocab.0.audioId: "audio.missing" does not match any audio record',
    ])
    expect(errorsFor((b) => (b.conversations[0].replies![0].next = 'conv.missing'))).toHaveLength(1)
    expect(errorsFor((b) => (b.lines[0].audioId = 'audio.missing'))).toEqual([
      'lines.0.audioId: "audio.missing" does not match any audio record',
    ])
  })

  it('links score markings to a vocab item and a usage phrase, once each, on an excerpt with a map', () => {
    const link = { markingId: 'dir-a', vocabId: 'vocab.atmen', usageId: 'vocab.takt' }
    const withMap = (b: ContentBundle) => Object.assign(b.scores[0], { map: 'scores/a/map.json' })
    expect(errorsFor((b) => Object.assign(withMap(b), { markings: [link] }))).toEqual([])
    expect(errorsFor((b) => Object.assign(withMap(b), { markings: [{ ...link, vocabId: 'vocab.missing', usageId: 'conv.a' }] }))).toEqual([
      'scores.0.markings.0.vocabId: "vocab.missing" does not match any vocab record',
      'scores.0.markings.0.usageId: "conv.a" is in conversations, expected vocab',
    ])
    expect(errorsFor((b) => Object.assign(withMap(b), { markings: [link, link] }))).toEqual([
      'scores.0.markings.1.markingId: duplicate marking "dir-a" in score.excerpt-1',
    ])
    expect(errorsFor((b) => (b.scores[0].markings = [link]))).toEqual(['scores.0.markings: marking cards need the excerpt\'s map'])
  })

  it('rejects lesson items of the wrong kind', () => {
    expect(errorsFor((b) => (b.lessons[0].itemIds = ['grammar.sie-imperativ']))).toEqual([
      'lessons.0.itemIds.0: "grammar.sie-imperativ" is in grammar, expected vocab',
    ])
  })
})

describe('phrase translation alternatives', () => {
  const phrase: ContentBundle['vocab'][number] = {
    id: 'phrase.wait',
    de: 'Warten Sie bitte',
    en: ['Please wait', 'Wait here'],
    partOfSpeech: 'phrase',
  }
  const check = (alternatives: unknown) => errorsFor((b) => b.vocab.push(Object.assign({ ...phrase }, { alternatives })))

  it('accepts reviewed answers in either or both languages without changing primary forms', () => {
    expect(check({ en: ['Hold on please'] })).toEqual([])
    expect(check({ de: ['Bitte warten Sie'] })).toEqual([])
    expect(check({ en: ['Hold on please'], de: ['Bitte warten Sie'] })).toEqual([])
  })

  it('requires nonempty answers, at least one language, and known language keys', () => {
    expect(check({})).toEqual([expect.stringMatching(/^vocab\.2\.alternatives:/)])
    expect(check({ en: [] })).toEqual([expect.stringMatching(/^vocab\.2\.alternatives\.en:/)])
    expect(check({ de: [' '] })).toEqual([expect.stringMatching(/^vocab\.2\.alternatives\.de\.0:/)])
    expect(check({ en: ['Hold on please'], fr: ['Attendez'] })).toEqual([expect.stringMatching(/^vocab\.2\.alternatives:/)])
  })

  it('restricts alternatives to phrases, preserving noun article requirements', () => {
    expect(errorsFor((b) => (b.vocab[0].alternatives = { de: ['Takt'] }))).toEqual([
      'vocab.0.alternatives: translation alternatives are only supported for phrases',
    ])
    expect(errorsFor((b) => Object.assign(b.vocab[0], { article: undefined, alternatives: { de: ['Takt'] } }))).toContain(
      'vocab.0.article: nouns must have an article',
    )
    expect(errorsFor((b) => (b.vocab[1].alternatives = { en: ['breathe'] }))).toEqual([
      'vocab.1.alternatives: translation alternatives are only supported for phrases',
    ])
  })

  it('rejects aliases duplicating primary, previous or other alternative answers under grading normalization', () => {
    expect(check({ en: [' PLEASE   WAIT '] })).toEqual([expect.stringContaining('alternatives.en.0: duplicate accepted answer')])
    expect(check({ en: ['wait here'] })).toEqual([expect.stringContaining('alternatives.en.0: duplicate accepted answer')])
    expect(check({ de: ['Bitte warten Sie', 'bitte  WARTEN Sie'] })).toEqual([
      expect.stringContaining('alternatives.de.1: duplicate accepted answer'),
    ])
    expect(errorsFor((b) => b.vocab.push({ ...phrase, de: 'Grüßen Sie ihn', alternatives: { de: ['Gruessen Sie ihn'] } }))).toEqual([
      expect.stringContaining('alternatives.de.0: duplicate accepted answer'),
    ])
  })

  it('rejects newly introduced typing prefixes in both languages and in either direction', () => {
    expect(check({ en: ['Please wait here'] })).toEqual([expect.stringContaining('alternatives.en: accepted answers have a typing prefix conflict')])
    expect(check({ de: ['Warten Sie'] })).toEqual([expect.stringContaining('alternatives.de: accepted answers have a typing prefix conflict')])
    expect(check({ de: ['Bitte warten Sie', 'Bitte warten Sie hier'] })).toEqual([
      expect.stringContaining('alternatives.de: accepted answers have a typing prefix conflict'),
    ])
  })

  it('rejects alternatives that only add optional punctuation', () => {
    expect(check({ en: ['Please wait!'], de: ['Warten Sie, bitte.'] })).toEqual([
      expect.stringContaining('alternatives.en.0: duplicate accepted answer'),
      expect.stringContaining('alternatives.de.0: duplicate accepted answer'),
    ])
  })
})

describe('scenes', () => {
  const scene = (): NonNullable<ContentBundle['lessons'][0]['scene']> => ({
    characters: [
      { characterId: 'karl', pose: 'neutral' },
      { characterId: 'mira', pose: 'action' },
    ],
    lines: [
      { characterId: 'karl', de: 'Guten Morgen!', en: 'Good morning!', audioId: 'audio.call' },
      { characterId: 'mira', de: 'Guten Morgen!', en: 'Good morning!' },
    ],
  })

  it('may be carried by a lesson, a grammar pattern or a conversation prompt', () => {
    const bundle = validBundle()
    bundle.lessons[0].scene = scene()
    bundle.grammar[0].scene = scene()
    bundle.conversations[0].scene = scene()
    expect(validateContent(bundle).ok).toBe(true)
  })

  it('has one or two characters and 1–4 lines', () => {
    expect(errorsFor((b) => (b.lessons[0].scene = { ...scene(), characters: [] }))).toContainEqual(expect.stringMatching(/^lessons\.0\.scene\.characters:/))
    expect(
      errorsFor((b) => (b.lessons[0].scene = { ...scene(), characters: [...scene().characters, { characterId: 'ines', pose: 'reward' }] })),
    ).toEqual([expect.stringMatching(/^lessons\.0\.scene\.characters:/)])
    expect(errorsFor((b) => (b.lessons[0].scene = { ...scene(), lines: [] }))).toEqual([expect.stringMatching(/^lessons\.0\.scene\.lines:/)])
    const five = Array.from({ length: 5 }, () => scene().lines[1])
    expect(errorsFor((b) => (b.lessons[0].scene = { ...scene(), lines: five }))).toEqual([expect.stringMatching(/^lessons\.0\.scene\.lines:/)])
    expect(errorsFor((b) => (b.lessons[0].scene = { ...scene(), lines: five.slice(0, 4) }))).toEqual([])
  })

  it('rejects an unknown pose', () => {
    const bad = scene()
    ;(bad.characters[0] as { pose: string }).pose = 'waving'
    expect(errorsFor((b) => (b.lessons[0].scene = bad))).toEqual([expect.stringMatching(/^lessons\.0\.scene\.characters\.0\.pose:/)])
  })

  it('needs each line spoken by one of the scene’s characters, each listed once', () => {
    const stranger = scene()
    stranger.lines[1].characterId = 'ines'
    expect(errorsFor((b) => (b.grammar[0].scene = stranger))).toEqual([
      expect.stringMatching(/^grammar\.0\.scene\.lines\.1\.characterId: "ines" speaks but is not one of the scene's characters/),
    ])
    const twice = scene()
    twice.characters[1].characterId = 'karl'
    expect(errorsFor((b) => (b.conversations[0].scene = { ...twice, lines: [twice.lines[0]] }))).toEqual([
      expect.stringMatching(/^conversations\.0\.scene\.characters\.1\.characterId: "karl" is in the scene twice/),
    ])
  })

  it('requires a line’s audioId to name an audio record', () => {
    const bad = scene()
    bad.lines[0].audioId = 'vocab.takt'
    expect(errorsFor((b) => (b.lessons[0].scene = bad))).toEqual(['lessons.0.scene.lines.0.audioId: "vocab.takt" is in vocab, expected audio'])
  })
})
