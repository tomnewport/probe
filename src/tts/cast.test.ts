import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { loadCast, resolveSpeaker, parseCastSheet, validateCast, type CastMember } from './cast'
import { FALLBACK_VOICES } from './plan'

const sheet = (json: object, extra = 'German audition line: “Guten Morgen!”') => `# Karl

Pförtner (stage-door keeper) · fictional recurring character for Probe.

| Neutral | Reward |
| --- | --- |
| ![Karl: neutral pose](karl-neutral.png) | ![Karl: reward pose](karl-reward.png) |

## Voice assignment

\`\`\`json
${JSON.stringify(json, null, 2)}
\`\`\`

${extra}

## Visual identity
`

const karl = { characterId: 'karl', speakerAliases: ['Karl', 'Pförtner'], voice: { languageCode: 'de-DE', name: 'de-DE-Chirp3-HD-Algieba' } }

describe('parseCastSheet', () => {
  it('reads the voice assignment JSON, name, role, poses and audition line', () => {
    expect(parseCastSheet(sheet(karl), 'karl.md')).toEqual({
      ...karl,
      name: 'Karl',
      role: 'Pförtner',
      poses: ['neutral', 'reward'],
      auditionLine: 'Guten Morgen!',
    })
  })

  it('rejects a malformed voice assignment block', () => {
    const broken = sheet(karl).replace('"characterId": "karl",', '"characterId": "karl"')
    expect(() => parseCastSheet(broken, 'karl.md')).toThrow(/karl\.md: voice assignment is not valid JSON/)
    expect(() => parseCastSheet(sheet({ ...karl, speakerAliases: [] }), 'karl.md')).toThrow(/speakerAliases/)
    const { voice: _, ...noVoice } = karl
    expect(() => parseCastSheet(sheet(noVoice), 'karl.md')).toThrow(/voice/)
  })

  it('rejects a sheet without a role line or pose images', () => {
    expect(() => parseCastSheet(sheet(karl).replace(/^Pförtner.*\n/m, ''), 'karl.md')).toThrow(/no "<role> · …" line/)
    expect(() => parseCastSheet(sheet(karl).replace(/!\[[^\]]*\]\([^)]*\)/g, ''), 'karl.md')).toThrow(/no pose images/)
  })

  it('rejects a sheet whose characterId does not match its file name', () => {
    expect(() => parseCastSheet(sheet(karl), 'carl.md')).toThrow(/carl\.md.*does not match the file name/)
  })

  it('rejects a voice outside de-DE and unknown fields', () => {
    expect(() => parseCastSheet(sheet({ ...karl, voice: { languageCode: 'en-US', name: 'en-US-x' } }), 'karl.md')).toThrow(/voice\.languageCode/)
    expect(() => parseCastSheet(sheet({ ...karl, speed: 1.2 }), 'karl.md')).toThrow(/Invalid cast sheet karl\.md/)
  })

  it('rejects a sheet without a voice assignment or audition line', () => {
    expect(() => parseCastSheet('# Karl\n', 'karl.md')).toThrow(/no "## Voice assignment"/)
    expect(() => parseCastSheet(sheet(karl, ''), 'karl.md')).toThrow(/no German audition line/)
  })
})

const member = (characterId: string, aliases: string[], voice: string): CastMember => ({
  characterId,
  name: characterId,
  role: 'Role',
  poses: ['neutral'],
  speakerAliases: aliases,
  voice: { languageCode: 'de-DE', name: voice },
  auditionLine: 'Hallo.',
})

describe('validateCast', () => {
  it('accepts distinct ids, voices and aliases', () => {
    expect(validateCast([member('a', ['A'], 'v1'), member('b', ['B'], 'v2')])).toEqual([])
  })

  it('reports a duplicate characterId', () => {
    expect(validateCast([member('a', ['A'], 'v1'), member('a', ['B'], 'v2')])).toContain('duplicate characterId "a"')
  })

  it('reports aliases that match two characters, ignoring case', () => {
    expect(validateCast([member('a', ['Regie'], 'v1'), member('b', ['regie'], 'v2')])).toEqual([
      'speaker alias "regie" matches both a and b',
    ])
  })

  it('reports shared, reserved and duplicate voices', () => {
    expect(validateCast([member('a', ['A'], 'v1'), member('b', ['B'], 'v1')])).toEqual(['b: voice v1 is already assigned to a'])
    expect(validateCast([member('a', ['A'], 'de-DE-Neural2-G')], ['de-DE-Neural2-G'])).toEqual([
      'a: voice de-DE-Neural2-G is reserved (narration, the learner or an uncast role)',
    ])
  })
})

describe('the cast in docs/characters', () => {
  const cast = loadCast(fileURLToPath(new URL('../../docs/characters', import.meta.url)), FALLBACK_VOICES.map((v) => v.name))

  it('assigns the exact Chirp 3 HD voices Tom listed', () => {
    expect(Object.fromEntries(cast.map((c) => [c.characterId, c.voice.name]))).toEqual({
      'frau-klose': 'de-DE-Chirp3-HD-Gacrux',
      'herr-berger': 'de-DE-Chirp3-HD-Achird',
      alex: 'de-DE-Chirp3-HD-Iapetus',
      'maestra-vera': 'de-DE-Chirp3-HD-Kore',
      mira: 'de-DE-Chirp3-HD-Aoede',
      ben: 'de-DE-Chirp3-HD-Algenib',
      nico: 'de-DE-Chirp3-HD-Puck',
      ines: 'de-DE-Chirp3-HD-Erinome',
      karl: 'de-DE-Chirp3-HD-Algieba',
      toni: 'de-DE-Chirp3-HD-Leda',
    })
    expect(cast.every((c) => c.voice.languageCode === 'de-DE' && c.auditionLine.length > 0)).toBe(true)
  })

  it('resolves the existing speakers', () => {
    expect(resolveSpeaker(cast, { speaker: 'Pförtner' })?.characterId).toBe('karl')
    expect(resolveSpeaker(cast, { speaker: 'Dirigent' })?.characterId).toBe('maestra-vera')
    expect(resolveSpeaker(cast, { speaker: 'Inspizientin' })?.characterId).toBe('ines')
    expect(resolveSpeaker(cast, { speaker: 'Souffleuse' })?.characterId).toBe('toni')
    expect(resolveSpeaker(cast, { speaker: 'KBB' })).toBeUndefined()
  })

  it('reads each character’s role and pose names from the sheet', () => {
    const karl = cast.find((c) => c.characterId === 'karl')!
    expect(karl).toMatchObject({ name: 'Karl', role: 'Pförtner', poses: ['neutral', 'action', 'reward'] })
    expect(cast.find((c) => c.characterId === 'maestra-vera')).toMatchObject({ name: 'Maestra Vera', role: 'Conductor' })
    expect(cast.every((c) => c.role.length > 0 && c.poses.length > 0)).toBe(true)
  })

  it('treats a missing directory as an empty cast', () => {
    expect(loadCast('/nonexistent/probe/characters')).toEqual([])
  })
})
