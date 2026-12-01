import { describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import type { CastMember } from './cast'
import { applyGeneratedAudio, clipKey, FALLBACK_VOICES, generatedManifest, planClips, resolveVoice } from './plan'

const cast: CastMember[] = [
  {
    characterId: 'karl',
    name: 'Karl',
    speakerAliases: ['Karl', 'Pförtner'],
    voice: { languageCode: 'de-DE', name: 'de-DE-Chirp3-HD-Algieba' },
    auditionLine: 'Guten Morgen!',
  },
  {
    characterId: 'maestra-vera',
    name: 'Maestra Vera',
    speakerAliases: ['Maestra Vera', 'Dirigent'],
    voice: { languageCode: 'de-DE', name: 'de-DE-Chirp3-HD-Kore' },
    auditionLine: 'Sehr gut.',
  },
]
const KARL = 'de-DE-Chirp3-HD-Algieba'
const fallbackNames = FALLBACK_VOICES.map((v) => v.name)

const bundle: ContentBundle = {
  version: 1,
  tracks: [{ id: 't', title: 'T', lessonIds: ['l.v', 'l.c'] }],
  lessons: [
    { id: 'l.v', title: 'V', type: 'vocab', itemIds: ['v.pf'] },
    { id: 'l.c', title: 'C', type: 'conversation', itemIds: ['c.pf', 'c.kbb', 'c.rec'] },
  ],
  vocab: [{ id: 'v.pf', de: 'Pförtner', en: ['porter'], partOfSpeech: 'noun', article: 'der', audioId: 'a.pf' }],
  grammar: [],
  conversations: [
    { id: 'c.pf', speaker: 'Pförtner', prompt: 'Guten Morgen!', modelAnswers: ['Hallo.'] },
    { id: 'c.kbb', speaker: 'KBB', prompt: 'Willkommen.', modelAnswers: ['Danke.'] },
    { id: 'c.rec', speaker: 'Dirigent', prompt: 'Noch einmal.', modelAnswers: ['Gern.'], audioId: 'a.rec' },
  ],
  stories: [{ id: 's.a', title: 'S', paragraphs: ['Eins.', 'Zwei.'], questions: [{ prompt: '?', kind: 'open', answers: ['x'] }] }],
  scores: [],
  audio: [
    { id: 'a.pf', file: 'audio/vocab/pfoertner.mp3', source: 'tts', transcript: 'der Pförtner' },
    { id: 'a.rec', file: 'audio/rec.mp3', source: 'recorded' },
    { id: 'a.reward', file: 'audio/reward.mp3', source: 'tts', transcript: 'Sehr schön!', characterId: 'karl' },
  ],
}

describe('resolveVoice', () => {
  it('uses the explicit character id first, then the speaker alias', () => {
    expect(resolveVoice(cast, { characterId: 'karl', speaker: 'Dirigent' }, 'x').voice.name).toBe(KARL)
    expect(resolveVoice(cast, { speaker: 'Dirigent' }, 'x')).toEqual({ voice: cast[1].voice, characterId: 'maestra-vera' })
    expect(resolveVoice(cast, { speaker: '  pförtner ' }, 'x').characterId).toBe('karl')
  })

  it('fails on a character id that is not in the cast', () => {
    expect(() => resolveVoice(cast, { characterId: 'nobody' }, 'x')).toThrow(/"nobody" is not in the cast/)
  })

  it('gives an unmatched speaker one fallback voice, whatever the item', () => {
    const a = resolveVoice(cast, { speaker: 'KBB' }, 'one')
    expect(a.characterId).toBeUndefined()
    expect(fallbackNames).toContain(a.voice.name)
    expect(resolveVoice(cast, { speaker: 'kbb' }, 'two')).toEqual(a)
  })

  it('narrates with a fallback voice chosen from the item id', () => {
    expect(fallbackNames).toContain(resolveVoice(cast, {}, 'story').voice.name)
    expect(resolveVoice(cast, {}, 'story')).toEqual(resolveVoice(cast, {}, 'story'))
  })
})

describe('clipKey', () => {
  it('depends on the text and the voice only', () => {
    const v = cast[0].voice
    expect(clipKey('Hallo', v)).toBe(clipKey(' Hallo ', v))
    expect(clipKey('Hallo', v)).not.toBe(clipKey('Hallo!', v))
    expect(clipKey('Hallo', v)).not.toBe(clipKey('Hallo', cast[1].voice))
  })
})

describe('planClips', () => {
  const plan = planClips(bundle, cast)
  const byTarget = Object.fromEntries(plan.clips.map((c) => [c.target, c]))

  it('covers authored TTS transcripts, conversation prompts and stories that lack audio', () => {
    expect(plan.clips.map((c) => c.target)).toEqual([
      'audio:a.pf',
      'audio:a.reward',
      'conversation:c.pf',
      'conversation:c.kbb',
      'story:s.a',
    ])
    expect(byTarget['story:s.a'].text).toBe('Eins.\n\nZwei.')
    expect(byTarget['conversation:c.pf'].audioId).toBe('tts.c.pf')
  })

  it('never generates for recorded audio', () => {
    expect(plan.clips.some((c) => c.target.includes('rec'))).toBe(false)
  })

  it('gives dialogue and spoken rewards of the same character the same exact voice', () => {
    expect(byTarget['conversation:c.pf'].voice.name).toBe(KARL)
    expect(byTarget['audio:a.reward'].voice.name).toBe(KARL)
    expect(byTarget['audio:a.reward'].characterId).toBe('karl')
    expect(fallbackNames).toContain(byTarget['conversation:c.kbb'].voice.name)
  })

  it('names clip files by key', () => {
    for (const c of plan.clips) expect(c.file).toBe(`tts/${c.key.slice(0, 32)}.mp3`)
  })

  it('keeps the same key when only the display name changes', () => {
    const renamed = { ...bundle, conversations: bundle.conversations.map((c) => (c.id === 'c.pf' ? { ...c, speaker: 'Karl' } : c)) }
    expect(planClips(renamed, cast)).toEqual(plan)
    const explicit = { ...bundle, conversations: bundle.conversations.map((c) => (c.id === 'c.pf' ? { ...c, speaker: 'Der Pförtner Karl', characterId: 'karl' } : c)) }
    expect(planClips(explicit, cast)).toEqual(plan)
  })

  it('uses the referencing conversation text and speaker for a TTS clip without a transcript', () => {
    const b: ContentBundle = {
      ...bundle,
      conversations: [{ id: 'c.x', speaker: 'Dirigent', prompt: 'Takt zwölf.', modelAnswers: ['Ja.'], audioId: 'a.x' }],
      stories: [],
      audio: [{ id: 'a.x', file: 'audio/x.mp3', source: 'tts' }, { id: 'a.none', file: 'audio/none.mp3', source: 'tts' }],
    }
    const p = planClips(b, cast)
    expect(p.clips).toMatchObject([{ target: 'audio:a.x', text: 'Takt zwölf.', characterId: 'maestra-vera' }])
    expect(p.skipped).toEqual(['a.none'])
  })

  it('fails on an unknown explicit character id, naming the record', () => {
    const b = { ...bundle, conversations: [{ ...bundle.conversations[0], characterId: 'nobody' }] }
    expect(() => planClips(b, cast)).toThrow(/conversation:c\.pf: characterId "nobody"/)
  })
})

describe('applyGeneratedAudio', () => {
  const plan = planClips(bundle, cast)

  it('attaches generated clips that exist and leaves the rest alone', () => {
    const exists = (f: string) => f !== plan.clips.find((c) => c.target === 'conversation:c.kbb')!.file
    const out = applyGeneratedAudio(bundle, plan, exists)
    const pf = plan.clips.find((c) => c.target === 'conversation:c.pf')!
    expect(out.conversations.find((c) => c.id === 'c.pf')?.audioId).toBe('tts.c.pf')
    expect(out.audio).toContainEqual({ id: 'tts.c.pf', file: pf.file, source: 'tts', transcript: 'Guten Morgen!' })
    expect(out.conversations.find((c) => c.id === 'c.kbb')?.audioId).toBeUndefined()
    expect(out.audio.find((a) => a.id === 'a.pf')?.file).toBe(plan.clips[0].file)
    expect(out.audio.find((a) => a.id === 'a.rec')).toEqual(bundle.audio[1])
    expect(bundle.conversations[0].audioId).toBeUndefined()
  })

  it('keeps a recording that replaced a generated clip, even if the old clip is still on disk', () => {
    const recorded: ContentBundle = {
      ...bundle,
      conversations: bundle.conversations.map((c) => (c.id === 'c.pf' ? { ...c, audioId: 'a.karl' } : c)),
      audio: [...bundle.audio, { id: 'a.karl', file: 'audio/karl.mp3', source: 'recorded' }],
    }
    const out = applyGeneratedAudio(recorded, planClips(recorded, cast), () => true)
    expect(out.conversations.find((c) => c.id === 'c.pf')?.audioId).toBe('a.karl')
    expect(out.audio.find((a) => a.id === 'tts.c.pf')).toBeUndefined()
  })
})

describe('generatedManifest', () => {
  it('lists each clip by target with its voice and text', () => {
    const m = generatedManifest(planClips(bundle, cast))
    expect(m.clips.map((c) => c.target)).toEqual([...m.clips.map((c) => c.target)].sort())
    expect(m.clips.find((c) => c.target === 'conversation:c.pf')).toMatchObject({ voice: KARL, languageCode: 'de-DE', characterId: 'karl' })
    expect(m.settings.encoder).toMatchObject({ channels: 1, bitrate: '48k', loudnorm: 'I=-16:TP=-2:LRA=11' })
  })
})
