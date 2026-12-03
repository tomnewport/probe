import { describe, expect, it } from 'vitest'
import { checkSpeakers, resolveSpeaker, speakerLabel, type Character } from './cast'
import type { ContentBundle } from './schema'

const character = (characterId: string, name: string, role: string, speakerAliases: string[]): Character => ({
  characterId,
  name,
  role,
  speakerAliases,
  voice: { languageCode: 'de-DE', name: `de-DE-${characterId}` },
  poses: ['neutral'],
})
const cast = [
  character('karl', 'Karl', 'Pförtner', ['Karl', 'Pförtner', 'Pfoertner']),
  character('maestra-vera', 'Maestra Vera', 'Conductor', ['Maestra Vera', 'Dirigent']),
]

describe('resolveSpeaker', () => {
  it('matches an authored alias, ignoring case, spacing and Unicode form', () => {
    expect(resolveSpeaker(cast, { speaker: 'Pförtner' })?.characterId).toBe('karl')
    expect(resolveSpeaker(cast, { speaker: '  PFÖRTNER ' })?.characterId).toBe('karl')
    expect(resolveSpeaker(cast, { speaker: 'Pfo\u0308rtner' })?.characterId).toBe('karl')
    expect(resolveSpeaker(cast, { speaker: 'pfoertner' })?.characterId).toBe('karl')
    expect(resolveSpeaker(cast, { speaker: 'Dirigent' })?.characterId).toBe('maestra-vera')
  })

  it('matches a characterId used as a speaker label', () => {
    expect(resolveSpeaker(cast, { speaker: 'Maestra-Vera' })?.characterId).toBe('maestra-vera')
  })

  it('prefers an explicit characterId over the speaker label', () => {
    expect(resolveSpeaker(cast, { speaker: 'Dirigent', characterId: 'karl' })?.characterId).toBe('karl')
  })

  it('returns nothing for an unmapped speaker, an unknown id or no speaker', () => {
    expect(resolveSpeaker(cast, { speaker: 'KBB' })).toBeUndefined()
    expect(resolveSpeaker(cast, { speaker: 'Pförtner', characterId: 'nobody' })).toBeUndefined()
    expect(resolveSpeaker(cast, {})).toBeUndefined()
  })
})

describe('speakerLabel', () => {
  it('shows a mapped speaker as "name · role"', () => {
    expect(speakerLabel(cast, { speaker: 'Pförtner' })).toBe('Karl · Pförtner')
    expect(speakerLabel(cast, { speaker: 'Dirigent' })).toBe('Maestra Vera · Conductor')
    expect(speakerLabel(cast, { speaker: 'Jemand', characterId: 'karl' })).toBe('Karl · Pförtner')
  })

  it('shows an unmapped speaker as authored', () => {
    expect(speakerLabel(cast, { speaker: 'KBB' })).toBe('KBB')
    expect(speakerLabel([], { speaker: 'Pförtner' })).toBe('Pförtner')
  })
})

const bundle = (conversations: ContentBundle['conversations'], audio: ContentBundle['audio'] = []): ContentBundle => ({
  version: 1,
  tracks: [],
  lessons: [],
  vocab: [],
  grammar: [],
  conversations,
  lines: [],
  stories: [],
  scores: [],
  audio,
})
const node = (id: string, speaker: string, characterId?: string) => ({ id, speaker, prompt: 'Hallo.', modelAnswers: ['Hallo.'], ...(characterId ? { characterId } : {}) })

describe('checkSpeakers', () => {
  it('accepts mapped speakers and known character ids', () => {
    const b = bundle([node('c.a', 'Pförtner'), node('c.b', 'Jemand', 'maestra-vera')], [{ id: 'a.r', file: 'r.mp3', source: 'tts', characterId: 'karl' }])
    expect(checkSpeakers(b, cast)).toEqual({ errors: [], warnings: [] })
  })

  it('reports an unknown characterId on dialogue and audio as an error', () => {
    const b = bundle([node('c.a', 'Pförtner', 'karel')], [{ id: 'a.r', file: 'r.mp3', source: 'tts', characterId: 'nobody' }])
    expect(checkSpeakers(b, cast).errors).toEqual([
      'conversations.0.characterId: "karel" is not in the cast (docs/characters)',
      'audio.0.characterId: "nobody" is not in the cast (docs/characters)',
    ])
  })

  it('checks a track’s cast against the cast sheets (#109)', () => {
    const b = { ...bundle([]), tracks: [{ id: 't', title: 'T', lessonIds: ['l'], cast: ['karl', 'karel'] }] }
    expect(checkSpeakers(b, cast).errors).toEqual(['tracks.0.cast.1.characterId: "karel" is not in the cast (docs/characters)'])
  })

  it('warns once per unmapped speaker, without failing', () => {
    const b = bundle([node('c.a', 'KBB'), node('c.b', 'Pförtner'), node('c.c', 'kbb')])
    expect(checkSpeakers(b, cast)).toEqual({
      errors: [],
      warnings: ['speaker "KBB" matches no cast alias and keeps the fallback voice (conversations.0, conversations.2)'],
    })
  })
})

describe('checkSpeakers on scenes', () => {
  const withScene = (characters: { characterId: string; pose: 'neutral' | 'action' | 'reward' }[]): ContentBundle => ({
    ...bundle([]),
    lessons: [
      {
        id: 'l.a',
        title: 'A',
        type: 'vocab',
        itemIds: ['v.a'],
        scene: { characters, lines: [{ characterId: characters[0].characterId, de: 'Hallo!', en: 'Hello!' }] },
      },
    ],
  })

  it('accepts cast characters in a pose they have', () => {
    expect(checkSpeakers(withScene([{ characterId: 'karl', pose: 'neutral' }]), cast).errors).toEqual([])
  })

  it('reports an unknown character or a pose the character doesn’t have', () => {
    expect(checkSpeakers(withScene([{ characterId: 'karel', pose: 'neutral' }]), cast).errors).toEqual([
      'lessons.0.scene.characters.0.characterId: "karel" is not in the cast (docs/characters)',
    ])
    expect(checkSpeakers(withScene([{ characterId: 'karl', pose: 'reward' }]), cast).errors).toEqual([
      'lessons.0.scene.characters.0.pose: Karl has no "reward" pose (docs/characters/karl-reward.png)',
    ])
  })
})
