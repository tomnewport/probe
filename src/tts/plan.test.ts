import { describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import type { CastMember } from './cast'
import { applyGeneratedAudio, clipKey, FALLBACK_VOICES, generatedManifest, LEARNER_VOICE, planClips, resolveVoice, ROLE_VOICES } from './plan'

const cast: CastMember[] = [
  {
    characterId: 'karl',
    name: 'Karl',
    role: 'Pförtner',
    speakerAliases: ['Karl', 'Pförtner'],
    voice: { languageCode: 'de-DE', name: 'de-DE-Chirp3-HD-Algieba' },
    poses: ['neutral'],
    auditionLine: 'Guten Morgen!',
  },
  {
    characterId: 'maestra-vera',
    name: 'Maestra Vera',
    role: 'Conductor',
    speakerAliases: ['Maestra Vera', 'Dirigent'],
    voice: { languageCode: 'de-DE', name: 'de-DE-Chirp3-HD-Kore' },
    poses: ['neutral'],
    auditionLine: 'Sehr gut.',
  },
]
const KARL = 'de-DE-Chirp3-HD-Algieba'
const fallbackNames = FALLBACK_VOICES.map((v) => v.name)

const bundle: ContentBundle = {
  version: 1,
  tracks: [{ id: 't', title: 'T', lessonIds: ['l.v', 'l.c'] }],
  lessons: [
    { id: 'l.v', title: 'V', type: 'vocab', itemIds: ['v.pf', 'v.probe', 'v.gleich'] },
    { id: 'l.c', title: 'C', type: 'conversation', itemIds: ['c.pf', 'c.kbb', 'c.rec'] },
  ],
  vocab: [
    { id: 'v.pf', de: 'Pförtner', en: ['porter'], partOfSpeech: 'noun', article: 'der', audioId: 'a.pf' },
    { id: 'v.probe', de: 'Probe', en: ['rehearsal'], partOfSpeech: 'noun', article: 'die' },
    { id: 'v.gleich', de: 'gleich', en: ['right away'], partOfSpeech: 'adverb' },
  ],
  grammar: [],
  conversations: [
    { id: 'c.pf', speaker: 'Pförtner', prompt: 'Guten Morgen!', modelAnswers: ['Hallo.'] },
    { id: 'c.kbb', speaker: 'KBB', prompt: 'Willkommen.', modelAnswers: ['Danke.'] },
    { id: 'c.rec', speaker: 'Dirigent', prompt: 'Noch einmal.', modelAnswers: ['Gern.'], audioId: 'a.rec' },
  ],
  stories: [{ id: 's.a', title: 'S', paragraphs: ['Eins.', 'Zwei.'], questions: [{ prompt: '?', kind: 'open', answers: ['x'] }] }],
  scores: [],
  lines: [],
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
    const a = resolveVoice(cast, { speaker: 'Souffleuse' }, 'one')
    expect(a.characterId).toBeUndefined()
    expect(fallbackNames).toContain(a.voice.name)
    expect(resolveVoice(cast, { speaker: 'souffleuse' }, 'two')).toEqual(a)
  })

  it('gives an uncast role its own role voice', () => {
    expect(resolveVoice(cast, { speaker: 'KBB' }, 'one')).toEqual({ voice: ROLE_VOICES.KBB })
    expect(resolveVoice(cast, { speaker: ' kbb ' }, 'two')).toEqual({ voice: ROLE_VOICES.KBB })
    expect(resolveVoice(cast, { speaker: 'Maskenbildner' }, 'x').voice).toEqual(ROLE_VOICES.Maskenbildner)
  })

  it('keeps the learner, role and cast voices apart', () => {
    const names = [LEARNER_VOICE, ...Object.values(ROLE_VOICES), ...FALLBACK_VOICES].map((v) => v.name)
    expect(new Set(names).size).toBe(names.length)
  })

  it('normalises unmatched speaker labels like alias matching, including inner whitespace', () => {
    for (const label of ['Frau  Inspizientin X', ' frau inspizientin\tx ', 'FRAU INSPIZIENTIN X']) {
      expect(resolveVoice(cast, { speaker: label }, 'a')).toEqual(resolveVoice(cast, { speaker: 'Frau Inspizientin X' }, 'b'))
    }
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

  it('covers authored TTS transcripts, conversation prompts, stories and vocab that lack audio', () => {
    expect(plan.clips.map((c) => c.target)).toEqual([
      'audio:a.pf',
      'audio:a.reward',
      'conversation:c.pf',
      'conversation:c.kbb',
      'answer:c.pf:0',
      'answer:c.kbb:0',
      'answer:c.rec:0',
      'story:s.a',
      'sentence:s.a:0',
      'sentence:s.a:1',
      'vocab:v.probe',
      'vocab:v.gleich',
    ])
    expect(byTarget['story:s.a'].text).toBe('Eins.\n\nZwei.')
    expect(byTarget['sentence:s.a:1']).toMatchObject({ audioId: 'tts.s.a.sentence.2', text: 'Zwei.', voice: byTarget['story:s.a'].voice })
    expect(byTarget['conversation:c.pf'].audioId).toBe('tts.c.pf')
  })

  it('speaks vocab as the listening drill shows it, with a narration voice from the item id', () => {
    expect(byTarget['vocab:v.probe']).toMatchObject({ audioId: 'tts.v.probe', text: 'die Probe', voice: resolveVoice(cast, {}, 'v.probe').voice })
    expect(byTarget['vocab:v.probe'].characterId).toBeUndefined()
    expect(byTarget['vocab:v.gleich'].text).toBe('gleich')
  })

  it('never generates for recorded audio', () => {
    expect(plan.clips.some((c) => c.target.includes('rec') && !c.target.startsWith('answer:'))).toBe(false)
  })

  it('speaks every model answer in the learner’s voice', () => {
    expect(byTarget['answer:c.pf:0']).toMatchObject({ audioId: 'tts.c.pf.answer.1', text: 'Hallo.', voice: LEARNER_VOICE })
    expect(byTarget['answer:c.pf:0'].characterId).toBeUndefined()
    expect(byTarget['conversation:c.pf'].voice.name).not.toBe(LEARNER_VOICE.name)
  })

  it('gives dialogue and spoken rewards of the same character the same exact voice', () => {
    expect(byTarget['conversation:c.pf'].voice.name).toBe(KARL)
    expect(byTarget['audio:a.reward'].voice.name).toBe(KARL)
    expect(byTarget['audio:a.reward'].characterId).toBe('karl')
    expect(byTarget['conversation:c.kbb'].voice).toEqual(ROLE_VOICES.KBB)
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

  it('keeps every audio key when a character is renamed in the cast', () => {
    const renamedCast = cast.map((c) => (c.characterId === 'karl' ? { ...c, name: 'Karl Huber', role: 'Portier' } : c))
    expect(planClips(bundle, renamedCast)).toEqual(plan)
  })

  it('uses the referencing conversation text and speaker for a TTS clip without a transcript', () => {
    const b: ContentBundle = {
      ...bundle,
      vocab: [],
      conversations: [{ id: 'c.x', speaker: 'Dirigent', prompt: 'Takt zwölf.', modelAnswers: ['Ja.'], audioId: 'a.x' }],
      stories: [],
      audio: [{ id: 'a.x', file: 'audio/x.mp3', source: 'tts' }, { id: 'a.none', file: 'audio/none.mp3', source: 'tts' }],
    }
    const p = planClips(b, cast)
    expect(p.clips).toMatchObject([{ target: 'audio:a.x', text: 'Takt zwölf.', characterId: 'maestra-vera' }, { target: 'answer:c.x:0', text: 'Ja.' }])
    expect(p.skipped).toEqual(['a.none'])
  })

  it('uses the referencing vocab item for a TTS clip without a transcript', () => {
    const b: ContentBundle = { ...bundle, audio: [{ id: 'a.pf', file: 'audio/vocab/pfoertner.mp3', source: 'tts' }] }
    expect(planClips(b, cast).clips.find((c) => c.target === 'audio:a.pf')?.text).toBe('der Pförtner')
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

  it('attaches generated vocab clips without touching vocab that has audio', () => {
    const probe = plan.clips.find((c) => c.target === 'vocab:v.probe')!
    const out = applyGeneratedAudio(bundle, plan, (f) => f === probe.file)
    expect(out.vocab.find((v) => v.id === 'v.probe')?.audioId).toBe('tts.v.probe')
    expect(out.audio).toContainEqual({ id: 'tts.v.probe', file: probe.file, source: 'tts', transcript: 'die Probe' })
    expect(out.vocab.find((v) => v.id === 'v.gleich')?.audioId).toBeUndefined()
    expect(out.vocab.find((v) => v.id === 'v.pf')?.audioId).toBe('a.pf')
    expect(bundle.vocab[1].audioId).toBeUndefined()
  })

  it('adds a model answer clip that exists as an audio record under its derived id', () => {
    const answer = plan.clips.find((c) => c.target === 'answer:c.pf:0')!
    const out = applyGeneratedAudio(bundle, plan, (f) => f === answer.file)
    expect(out.audio).toContainEqual({ id: 'tts.c.pf.answer.1', file: answer.file, source: 'tts', transcript: 'Hallo.' })
    expect(out.audio.some((a) => a.id === 'tts.c.kbb.answer.1')).toBe(false)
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
  it('speaks spoken lines in their speaker’s voice, from an authored record or as a derived clip', () => {
    const b: ContentBundle = {
      ...bundle,
      lines: [
        { id: 'l.weg', speaker: 'Pförtner', de: 'Gehen Sie geradeaus.', en: 'Go straight on.', audioId: 'a.weg' },
        { id: 'l.ruf', speaker: 'Inspizient', de: 'Bitte zur Bühne!', en: 'To the stage, please!' },
      ],
      audio: [...bundle.audio, { id: 'a.weg', file: 'audio/weg.mp3', source: 'tts' }],
    }
    const { clips } = planClips(b, cast)
    const weg = clips.find((c) => c.target === 'audio:a.weg')!
    expect(weg).toMatchObject({ audioId: 'a.weg', text: 'Gehen Sie geradeaus.', characterId: 'karl' })
    expect(weg.voice.name).toBe(KARL)
    const ruf = clips.find((c) => c.target === 'line:l.ruf')!
    expect(ruf).toMatchObject({ audioId: 'tts.l.ruf', text: 'Bitte zur Bühne!' })
    // Only lines without audio get a derived clip.
    expect(clips.some((c) => c.target === 'line:l.weg')).toBe(false)
    const applied = applyGeneratedAudio(b, { clips, skipped: [] }, () => true)
    expect(applied.lines.map((l) => l.audioId)).toEqual(['a.weg', 'tts.l.ruf'])
    expect(applied.audio).toContainEqual({ id: 'a.weg', file: weg.file, source: 'tts' })
    expect(applied.audio).toContainEqual({ id: 'tts.l.ruf', file: ruf.file, source: 'tts', transcript: 'Bitte zur Bühne!' })
  })

  it('lists each clip by target with its voice and text', () => {
    const m = generatedManifest(planClips(bundle, cast))
    expect(m.clips.map((c) => c.target)).toEqual([...m.clips.map((c) => c.target)].sort())
    expect(m.clips.find((c) => c.target === 'conversation:c.pf')).toMatchObject({ voice: KARL, languageCode: 'de-DE', characterId: 'karl' })
    expect(m.settings.encoder).toMatchObject({ channels: 1, bitrate: '48k', loudnorm: 'I=-16:TP=-2:LRA=11' })
  })
})

describe('scene lines', () => {
  const withScenes: ContentBundle = {
    ...bundle,
    lessons: [
      {
        ...bundle.lessons[0],
        scene: {
          characters: [
            { characterId: 'karl', pose: 'neutral' },
            { characterId: 'maestra-vera', pose: 'action' },
          ],
          lines: [
            { characterId: 'karl', de: 'Guten Morgen!', en: 'Good morning!' },
            { characterId: 'maestra-vera', de: 'Morgen, Karl.', en: 'Morning, Karl.', audioId: 'a.scene' },
            { characterId: 'maestra-vera', de: 'Bis später.', en: 'See you later.', audioId: 'a.rec' },
          ],
        },
      },
      bundle.lessons[1],
    ],
    audio: [...bundle.audio, { id: 'a.scene', file: 'audio/scene.mp3', source: 'tts' }],
  }

  it('gets a clip in the speaking character’s voice, unless it has recorded audio', () => {
    const plan = planClips(withScenes, cast)
    expect(plan.clips.find((c) => c.target === 'scene:l.v:0')).toMatchObject({
      audioId: 'tts.l.v.scene.1',
      text: 'Guten Morgen!',
      characterId: 'karl',
      voice: { name: KARL },
    })
    // An authored tts record without a transcript speaks the line's German, in its speaker's voice.
    expect(plan.clips.find((c) => c.target === 'audio:a.scene')).toMatchObject({ text: 'Morgen, Karl.', characterId: 'maestra-vera' })
    expect(plan.clips.some((c) => c.target === 'scene:l.v:1' || c.target === 'scene:l.v:2')).toBe(false)
  })

  it('attaches a generated clip to its line', () => {
    const plan = planClips(withScenes, cast)
    const out = applyGeneratedAudio(withScenes, plan, () => true)
    expect(out.lessons[0].scene?.lines.map((l) => l.audioId)).toEqual(['tts.l.v.scene.1', 'a.scene', 'a.rec'])
    expect(out.audio).toContainEqual(expect.objectContaining({ id: 'tts.l.v.scene.1', source: 'tts', transcript: 'Guten Morgen!' }))
    // The authored bundle is untouched.
    expect(withScenes.lessons[0].scene?.lines[0].audioId).toBeUndefined()
  })
})
