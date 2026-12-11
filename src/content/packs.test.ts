import { describe, expect, it } from 'vitest'
import { buildPackManifest, contentUrl, trackAudioIds, withAvailableAudio } from './packs'
import type { ContentBundle } from './schema'

const bundle: ContentBundle = {
  version: 3,
  tracks: [
    { id: 'ankommen', title: 'Ankommen', lessonIds: ['l.vocab', 'l.conv'] },
    { id: 'grammatik', title: 'Grammatik', lessonIds: ['l.grammar'] },
    { id: 'leer', title: 'Leer', lessonIds: ['l.silent'] },
  ],
  lessons: [
    { id: 'l.vocab', title: 'Vocab', type: 'vocab', itemIds: ['v.a', 'v.b', 'v.c'] },
    { id: 'l.conv', title: 'Conv', type: 'conversation', itemIds: ['c.a'] },
    { id: 'l.grammar', title: 'Grammar', type: 'grammar', itemIds: ['g.a'] },
    { id: 'l.silent', title: 'Silent', type: 'vocab', itemIds: ['v.c'] },
  ],
  vocab: [
    { id: 'v.a', de: 'Probe', en: ['rehearsal'], partOfSpeech: 'noun', article: 'die', audioId: 'a.probe' },
    { id: 'v.b', de: 'proben', en: ['to rehearse'], partOfSpeech: 'verb', audioId: 'a.missing' },
    { id: 'v.c', de: 'leise', en: ['quiet'], partOfSpeech: 'adjective' },
  ],
  grammar: [
    {
      id: 'g.a',
      title: 'Modal verbs',
      examples: [
        { de: 'Ich muss proben.', en: 'I have to rehearse.', audioId: 'a.muss' },
        { de: 'Ich kann singen.', en: 'I can sing.', audioId: 'a.probe' },
      ],
      variations: [
        { id: 'singen', prompt: 'sing (können)', answers: ['Ich kann singen.'] },
        { id: 'proben', prompt: 'rehearse (müssen)', answers: ['Ich muss proben.'] },
        { id: 'atmen', prompt: 'breathe (können)', answers: ['Ich kann atmen.'] },
        { id: 'warten', prompt: 'wait (müssen)', answers: ['Ich muss warten.'] },
        { id: 'kommen', prompt: 'come (können)', answers: ['Ich kann kommen.'] },
        { id: 'gehen', prompt: 'go (müssen)', answers: ['Ich muss gehen.'] },
      ],
    },
  ],
  conversations: [{ id: 'c.a', speaker: 'KBB', prompt: 'Hallo!', modelAnswers: ['Hallo!'], audioId: 'a.hallo' }],
  stories: [],
  scores: [],
  lines: [],
  audio: [
    { id: 'a.probe', file: 'audio/probe.mp3', source: 'tts' },
    { id: 'a.missing', file: 'audio/missing.mp3', source: 'tts' },
    { id: 'a.muss', file: 'audio/muss.mp3', source: 'recorded' },
    { id: 'a.hallo', file: 'audio/hallo.mp3', source: 'tts' },
  ],
}

const sizes: Record<string, number> = { 'audio/probe.mp3': 1000, 'audio/muss.mp3': 250, 'audio/hallo.mp3': 40 }

describe('trackAudioIds', () => {
  it('lists the audio used by a track’s lessons, in order, without duplicates', () => {
    expect(trackAudioIds(bundle, 'ankommen')).toEqual(['a.probe', 'a.missing', 'a.hallo'])
    expect(trackAudioIds(bundle, 'grammatik')).toEqual(['a.muss', 'a.probe'])
    expect(trackAudioIds(bundle, 'leer')).toEqual([])
    expect(trackAudioIds(bundle, 'nope')).toEqual([])
  })

  it('includes the clips of the vocab and usage records a score’s markings link to', () => {
    const withScore: ContentBundle = {
      ...bundle,
      tracks: [{ id: 'probe', title: 'Probe', lessonIds: ['l.score'] }],
      lessons: [...bundle.lessons, { id: 'l.score', title: 'Score', type: 'score', itemIds: ['s.a'] }],
      vocab: [...bundle.vocab, { id: 'v.ruhig', de: 'ruhig', en: ['calm'], partOfSpeech: 'adjective', audioId: 'a.ruhig' }],
      scores: [
        {
          id: 's.a',
          title: 'Excerpt',
          composer: 'Composer',
          work: 'Work',
          source: 'Edition',
          rights: 'Public domain',
          audioId: 'a.muss',
          markings: [
            { markingId: 'm1', vocabId: 'v.ruhig', usageId: 'v.a' },
            { markingId: 'm2', vocabId: 'v.c', usageId: 'v.ruhig' },
          ],
        },
      ],
    }
    expect(trackAudioIds(withScore, 'probe')).toEqual(['a.muss', 'a.ruhig', 'a.probe'])
  })
})

describe('buildPackManifest', () => {
  const { manifest, missing } = buildPackManifest(bundle, (f) => sizes[f])

  it('makes one pack per track with its files and total size', () => {
    expect(manifest.contentVersion).toBe(3)
    expect(manifest.packs).toEqual([
      {
        id: 'ankommen',
        title: 'Ankommen',
        bytes: 1040,
        files: [
          { url: 'content/audio/probe.mp3', bytes: 1000, source: 'tts' },
          { url: 'content/audio/hallo.mp3', bytes: 40, source: 'tts' },
        ],
      },
      {
        id: 'grammatik',
        title: 'Grammatik',
        bytes: 1250,
        files: [
          { url: 'content/audio/muss.mp3', bytes: 250, source: 'recorded' },
          { url: 'content/audio/probe.mp3', bytes: 1000, source: 'tts' },
        ],
      },
      { id: 'leer', title: 'Leer', bytes: 0, files: [] },
    ])
  })

  it('leaves out and reports missing files', () => {
    expect(missing).toEqual(['audio/missing.mp3'])
  })

  it('counts a file shared by two clips once', () => {
    const shared = { ...bundle, audio: bundle.audio.map((a) => (a.id === 'a.hallo' ? { ...a, file: 'audio/probe.mp3' } : a)) }
    expect(buildPackManifest(shared, (f) => sizes[f]).manifest.packs[0].bytes).toBe(1000)
  })
})

describe('withAvailableAudio', () => {
  const withScenes: ContentBundle = {
    ...bundle,
    stories: [{ id: 's.a', title: 'Story', paragraphs: ['Text.'], audioId: 'a.missing', questions: [{ prompt: 'Q?', kind: 'short', answers: ['A'] }] }],
    lines: [{ id: 'line.a', speaker: 'Inspizient', de: 'Bitte!', en: 'Please!', audioId: 'a.missing' }],
  }
  const available = withAvailableAudio(withScenes, (f) => sizes[f] !== undefined)

  it('drops clips whose file is not in the build and clears every reference to them', () => {
    expect(available.audio.map((a) => a.id)).toEqual(['a.probe', 'a.muss', 'a.hallo'])
    expect(available.vocab.map((v) => v.audioId)).toEqual(['a.probe', undefined, undefined])
    expect('audioId' in available.vocab[1]).toBe(false)
    expect(available.stories[0].audioId).toBeUndefined()
    expect(available.lines[0].audioId).toBeUndefined()
    expect(available.grammar[0].examples.map((e) => e.audioId)).toEqual(['a.muss', 'a.probe'])
    expect(available.conversations[0].audioId).toBe('a.hallo')
  })

  it('leaves the source bundle unchanged, and returns it as is when every clip is available', () => {
    expect(withScenes.vocab[1].audioId).toBe('a.missing')
    expect(withAvailableAudio(bundle, () => true)).toBe(bundle)
  })
})

describe('contentUrl', () => {
  it('places content files under content/', () => {
    expect(contentUrl('audio/x.mp3')).toBe('content/audio/x.mp3')
    expect(contentUrl('/audio/x.mp3')).toBe('content/audio/x.mp3')
  })
})

describe('scene audio', () => {
  const scene = (audioId: string) => ({
    characters: [{ characterId: 'karl', pose: 'neutral' as const }],
    lines: [{ characterId: 'karl', de: 'Hallo!', en: 'Hello!', audioId }],
  })
  const withScenes: ContentBundle = {
    ...bundle,
    lessons: bundle.lessons.map((l) => (l.id === 'l.vocab' ? { ...l, scene: scene('a.hallo') } : l)),
    grammar: [{ ...bundle.grammar[0], scene: scene('a.missing') }],
  }

  it('belongs to the pack of the track whose lesson or item carries the scene', () => {
    expect(trackAudioIds(withScenes, 'ankommen')).toEqual(['a.hallo', 'a.probe', 'a.missing'])
    expect(trackAudioIds(withScenes, 'grammatik')).toEqual(['a.missing', 'a.muss', 'a.probe'])
  })

  it('is cleared from a line when its clip isn’t in the build', () => {
    const out = withAvailableAudio(withScenes, (f) => f !== 'audio/missing.mp3')
    expect(out.grammar[0].scene?.lines[0].audioId).toBeUndefined()
    expect(out.lessons[0].scene?.lines[0].audioId).toBe('a.hallo')
  })
})

describe('model answer audio', () => {
  it('belongs to the conversation’s track once its clip has been generated', () => {
    const withAnswer: ContentBundle = {
      ...bundle,
      audio: [...bundle.audio, { id: 'tts.c.a.answer.1', file: 'tts/answer.mp3', source: 'tts', transcript: 'Hallo!' }],
    }
    expect(trackAudioIds(withAnswer, 'ankommen')).toContain('tts.c.a.answer.1')
    expect(trackAudioIds(bundle, 'ankommen')).not.toContain('tts.c.a.answer.1')
  })
})
